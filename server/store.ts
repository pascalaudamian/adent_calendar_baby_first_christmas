import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AccessMode,
  ActivityLogRecord,
  CalendarDayAdmin,
  CalendarMemberRecord,
  CalendarSettings,
  DashboardStats,
  DayStatus,
  FamilyInvitationRecord,
  ImageVariantTier,
  InvitationPreviewResponse,
  InvitationStatus,
  SignedImageVariantsMap,
  StoredImageVariantsMap,
  UserProfile,
  UserRole,
} from '../src/types/calendar.ts';
import {
  getContentTypeFromPath,
  MAX_IMAGE_FILE_SIZE_BYTES,
  processUploadedImage,
  SUPPORTED_IMAGE_MIME_TYPES,
} from './images.ts';
import { hashSecret, sha256Hex, signMediaUrl, verifySecret } from './security.ts';
import { computeScheduledDate, isDateUnlocked, normalizeTimezone } from './timezone.ts';

interface InternalUserRecord extends UserProfile {
  password_hash: string;
  created_at: string;
}

interface InternalCalendarRecord extends CalendarSettings {
  family_password_hash: string | null;
  created_at: string;
}

interface InternalInvitationRecord extends FamilyInvitationRecord {
  calendar_id: string;
  token_hash: string;
  created_by: string | null;
}

interface LocalDatabase {
  admin: InternalUserRecord | null;
  users?: InternalUserRecord[];
  calendar: InternalCalendarRecord;
  days: CalendarDayAdmin[];
  invites: Array<{
    id: string;
    calendar_id: string;
    label: string;
    token_hash: string;
    token_prefix: string;
    revoked: boolean;
    created_at: string;
    last_used_at: string | null;
  }>;
  familyInvitations?: InternalInvitationRecord[];
  members?: CalendarMemberRecord[];
  activityLogs?: ActivityLogRecord[];
}

const DATA_DIR = process.env.VERCEL
  ? path.join('/tmp', 'little-moments-data')
  : path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function ensureLocalDirs(): void {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const projectRef = (process.env.ADVENT_SUPABASE_PROJECT_REF || '').trim();
  const url = (
    process.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL ||
    process.env.ADVENT_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    (projectRef ? `https://${projectRef}.supabase.co` : '')
  ).trim();
  const serviceKey = (
    process.env.ADVENT_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.ADVENT_SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const ensuredBuckets = new Set<string>();

async function ensurePrivateStorageBucket(sb: SupabaseClient, bucket: string): Promise<void> {
  if (ensuredBuckets.has(bucket)) return;
  const { data } = await sb.storage.getBucket(bucket);
  const bucketConfig = {
    public: false,
    fileSizeLimit: MAX_IMAGE_FILE_SIZE_BYTES,
    allowedMimeTypes: [...SUPPORTED_IMAGE_MIME_TYPES],
  };
  if (!data) {
    await sb.storage.createBucket(bucket, bucketConfig);
  } else {
    await sb.storage.updateBucket(bucket, bucketConfig).catch(() => {});
  }
  ensuredBuckets.add(bucket);
}

export function isSupabaseBackendConfigured(): boolean {
  return getSupabaseAdminClient() !== null;
}

function getStorageBucketName(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'advent-photos').trim();
}

function normalizeUserRole(rawRole: string | null | undefined): UserRole {
  if (rawRole === 'admin' || rawRole === 'parent' || rawRole === 'family_member') {
    return rawRole;
  }
  return 'family_member';
}

function isMissingColumnError(err: { message?: string; code?: string } | null | undefined, col: string): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return err.code === '42703' || err.code === 'PGRST204' || msg.includes(col.toLowerCase());
}

function isMissingTableError(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === 'PGRST205' ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

async function fetchProfileRowById(
  sb: SupabaseClient,
  userId: string,
  fallbackFullName = ''
): Promise<UserProfile | null> {
  const res1 = await sb
    .from('profiles')
    .select('id, full_name, email, role, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (!res1.error) {
    if (!res1.data) return null;
    return {
      id: res1.data.id,
      full_name: res1.data.full_name || fallbackFullName || '',
      email: res1.data.email,
      role: normalizeUserRole(res1.data.role),
      created_at: res1.data.created_at,
    };
  }

  if (isMissingColumnError(res1.error, 'full_name')) {
    const res2 = await sb
      .from('profiles')
      .select('id, email, role, created_at')
      .eq('id', userId)
      .maybeSingle();
    if (res2.error) {
      throw new Error(`Failed to read profile record: ${res2.error.message}`);
    }
    if (!res2.data) return null;
    return {
      id: res2.data.id,
      full_name: fallbackFullName || '',
      email: res2.data.email,
      role: normalizeUserRole(res2.data.role),
      created_at: res2.data.created_at,
    };
  }

  throw new Error(`Failed to read profile record: ${res1.error.message}`);
}

async function upsertProfileSafely(
  sb: SupabaseClient,
  row: { id: string; full_name: string; email: string; role: UserRole },
  mode: 'insert' | 'upsert' = 'upsert'
): Promise<void> {
  const exec = (payload: Record<string, unknown>) =>
    mode === 'insert'
      ? sb.from('profiles').insert(payload)
      : sb.from('profiles').upsert(payload);

  const attempt1 = await exec(row);
  if (!attempt1.error) return;

  let payload: Record<string, unknown> = { ...row };
  if (isMissingColumnError(attempt1.error, 'full_name')) {
    payload = { id: row.id, email: row.email, role: row.role };
  }
  if (
    attempt1.error.message?.toLowerCase().includes('role') &&
    row.role === 'family_member'
  ) {
    payload = { ...payload, role: 'visitor' };
  }

  const attempt2 = await exec(payload);
  if (attempt2.error) {
    if (
      attempt2.error.message?.toLowerCase().includes('role') &&
      payload.role === 'family_member'
    ) {
      const attempt3 = await exec({ ...payload, role: 'visitor' });
      if (!attempt3.error) return;
      throw new Error(attempt3.error.message);
    }
    throw new Error(attempt2.error.message);
  }
}

function computeEffectiveInvitationStatus(inv: {
  status: string;
  revoked_at: string | null;
  expires_at: string | null;
  use_count: number;
  max_uses: number;
}): InvitationStatus {
  if (inv.revoked_at || inv.status === 'revoked') return 'revoked';
  if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return 'expired';
  if (inv.status === 'accepted' || inv.use_count > 0) return 'accepted';
  return 'pending';
}

function createInitialCalendarAndDays(): { calendar: InternalCalendarRecord; days: CalendarDayAdmin[] } {
  const now = new Date().toISOString();
  const calendarId = crypto.randomUUID();
  const startDate = '2026-12-01';
  const totalDays = 24;
  const calendar: InternalCalendarRecord = {
    id: calendarId,
    baby_name: '',
    calendar_title: '24 Little Moments',
    calendar_year: 2026,
    start_date: startDate,
    end_date: '2026-12-24',
    timezone: 'Europe/Bucharest',
    total_days: totalDays,
    hero_title: 'A Little Surprise Every Day',
    hero_subtitle: '24 days. 24 little memories. One beautiful story.',
    countdown_visible: true,
    music_enabled: true,
    snow_enabled: true,
    public_calendar_enabled: true,
    access_mode: 'invite',
    family_password_hash: null,
    is_active: true,
    created_at: now,
    updated_at: now,
  };

  const days: CalendarDayAdmin[] = Array.from({ length: totalDays }, (_, idx) => {
    const dayNumber = idx + 1;
    return {
      id: crypto.randomUUID(),
      calendar_id: calendarId,
      day_number: dayNumber,
      scheduled_date: computeScheduledDate(startDate, dayNumber),
      storage_path: null,
      thumbnail_path: null,
      file_hash: null,
      photo_url: null,
      thumbnail_url: null,
      photo_title: '',
      message: '',
      caption: '',
      status: 'empty',
      published_at: null,
      created_at: now,
      updated_at: now,
    };
  });

  return { calendar, days };
}

function readLocalDb(): LocalDatabase {
  ensureLocalDirs();
  if (!fs.existsSync(DB_FILE)) {
    const { calendar, days } = createInitialCalendarAndDays();
    const initial: LocalDatabase = {
      admin: null,
      users: [],
      calendar,
      days,
      invites: [],
      familyInvitations: [],
      members: [],
      activityLogs: [],
    };
    writeLocalDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  const parsed = JSON.parse(raw) as LocalDatabase;
  if (!parsed.users) parsed.users = parsed.admin ? [parsed.admin] : [];
  if (!parsed.familyInvitations) parsed.familyInvitations = [];
  if (!parsed.members) parsed.members = [];
  if (!parsed.activityLogs) parsed.activityLogs = [];
  return parsed;
}

function writeLocalDb(db: LocalDatabase): void {
  ensureLocalDirs();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

export function resolveSafeUploadPath(storagePath: string): string {
  ensureLocalDirs();
  const cleanRel = storagePath.replace(/^\/+/, '');
  const resolved = path.resolve(UPLOADS_DIR, cleanRel);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return resolved;
}

function collectDayVariantPaths(day: CalendarDayAdmin): string[] {
  const paths: string[] = [];
  if (day.storage_path) paths.push(day.storage_path);
  if (day.thumbnail_path) paths.push(day.thumbnail_path);
  if (day.original_path) paths.push(day.original_path);
  if (day.image_variants) {
    for (const entry of Object.values(day.image_variants)) {
      if (!entry) continue;
      if (entry.avif) paths.push(entry.avif);
      if (entry.webp) paths.push(entry.webp);
      if (entry.fallback) paths.push(entry.fallback);
    }
  }
  return Array.from(new Set(paths));
}

function collectDisplayPaths(day: CalendarDayAdmin): string[] {
  const paths: string[] = [];
  if (day.storage_path) paths.push(day.storage_path);
  if (day.thumbnail_path) paths.push(day.thumbnail_path);
  if (day.image_variants) {
    for (const entry of Object.values(day.image_variants)) {
      if (!entry) continue;
      if (entry.avif) paths.push(entry.avif);
      if (entry.webp) paths.push(entry.webp);
      if (entry.fallback) paths.push(entry.fallback);
    }
  }
  return paths;
}

function buildLocalSignedDayUrls(
  day: CalendarDayAdmin,
  scope: 'public' | 'admin'
): {
  photo_url: string | null;
  thumbnail_url: string | null;
  variants: SignedImageVariantsMap | null;
} {
  let variants: SignedImageVariantsMap | null = null;
  if (day.image_variants && Object.keys(day.image_variants).length > 0) {
    variants = {};
    for (const [tierKey, entry] of Object.entries(day.image_variants) as Array<
      [ImageVariantTier, NonNullable<StoredImageVariantsMap[ImageVariantTier]>]
    >) {
      if (!entry) continue;
      variants[tierKey] = {
        width: entry.width,
        height: entry.height,
        avif_url: entry.avif ? signMediaUrl(day.id, `${tierKey}.avif`, entry.avif, scope) : null,
        webp_url: entry.webp ? signMediaUrl(day.id, `${tierKey}.webp`, entry.webp, scope) : null,
        fallback_url: signMediaUrl(day.id, `${tierKey}.fallback`, entry.fallback, scope),
        fallback_mime: entry.fallback_mime,
      };
    }
  }

  return {
    photo_url: day.storage_path ? signMediaUrl(day.id, 'full', day.storage_path, scope) : null,
    thumbnail_url: day.thumbnail_path
      ? signMediaUrl(day.id, 'thumb', day.thumbnail_path, scope)
      : null,
    variants,
  };
}

export class CalendarRepository {
  // ---------------------------------------------------------------------------
  // Authentication & Profile Management (RBAC: admin | parent | family_member)
  // ---------------------------------------------------------------------------
  async getAdminAuthState(): Promise<{
    needsSetup: boolean;
    supabaseConfigured: boolean;
    envAdminConfigured: boolean;
  }> {
    const supabaseConfigured = isSupabaseBackendConfigured();
    const envEmail = process.env.ADMIN_EMAIL?.trim();
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    const envAdminConfigured = Boolean(envEmail && envPassword);

    const sb = getSupabaseAdminClient();
    if (sb) {
      if (envAdminConfigured) {
        return { needsSetup: false, supabaseConfigured: true, envAdminConfigured: true };
      }
      const { count, error } = await sb
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');
      const needsSetup = !error && (count ?? 0) === 0;
      return { needsSetup, supabaseConfigured: true, envAdminConfigured: false };
    }

    const db = readLocalDb();
    const hasAdmin =
      Boolean(db.admin) || Boolean(db.users?.some((u) => u.role === 'admin'));
    const needsSetup = !envAdminConfigured && !hasAdmin;
    return { needsSetup, supabaseConfigured: false, envAdminConfigured };
  }

  async claimInitialAdmin(
    email: string,
    password: string,
    fullName = 'Calendar Administrator'
  ): Promise<UserProfile> {
    const envEmail = process.env.ADMIN_EMAIL?.trim();
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    if (envEmail && envPassword) {
      throw new Error('Admin credentials are already configured via environment variables');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim() || 'Calendar Administrator';
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { count } = await sb
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');
      if ((count ?? 0) > 0) {
        throw new Error('Initial administrator account has already been claimed');
      }
      const { data: created, error: createErr } = await sb.auth.admin.createUser({
        email: normalizedEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: cleanName },
      });
      if (createErr || !created.user) {
        throw new Error(createErr?.message || 'Failed to create Supabase admin user');
      }
      await upsertProfileSafely(sb, {
        id: created.user.id,
        full_name: cleanName,
        email: normalizedEmail,
        role: 'admin',
      });
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      await this.logActivity(cal.id, created.user.id, 'admin_claimed', {
        email: normalizedEmail,
      });
      return {
        id: created.user.id,
        full_name: cleanName,
        email: normalizedEmail,
        role: 'admin',
      };
    }

    const db = readLocalDb();
    if (db.admin !== null || db.users?.some((u) => u.role === 'admin')) {
      throw new Error('Initial administrator account has already been claimed');
    }
    const admin: InternalUserRecord = {
      id: crypto.randomUUID(),
      full_name: cleanName,
      email: normalizedEmail,
      password_hash: hashSecret(password),
      role: 'admin',
      created_at: new Date().toISOString(),
    };
    db.admin = admin;
    db.users = [...(db.users || []), admin];
    writeLocalDb(db);
    return {
      id: admin.id,
      full_name: admin.full_name,
      email: admin.email,
      role: 'admin',
    };
  }

  /**
   * Public user registration (/signup):
   * SECURITY INVARIANT: Never creates 'admin' accounts. Always assigns 'family_member'.
   */
  async registerFamilyAccount(input: {
    fullName: string;
    email: string;
    password: string;
    inviteToken?: string;
  }): Promise<{
    user: UserProfile;
    requiresEmailVerification: boolean;
    linkedToCalendar: boolean;
  }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const cleanName = input.fullName.trim();
    const sb = getSupabaseAdminClient();

    if (sb) {
      // Check if an account already exists with this email
      const { data: existingProfile } = await sb
        .from('profiles')
        .select('id')
        .eq('email', normalizedEmail)
        .maybeSingle();
      if (existingProfile) {
        throw new Error('An account with this email address already exists.');
      }

      // Use Supabase Auth signUp when anon client settings support email confirmation,
      // falling back cleanly if signUp returns a user
      const url = (
        process.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL ||
        process.env.ADVENT_SUPABASE_URL ||
        process.env.SUPABASE_URL ||
        process.env.VITE_SUPABASE_URL ||
        ''
      ).trim();
      const anonKey = (
        process.env.NEXT_PUBLIC_ADVENT_SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_ADVENT_SUPABASE_PUBLISHABLE_KEY ||
        process.env.ADVENT_SUPABASE_PUBLISHABLE_KEY ||
        process.env.ADVENT_SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_ANON_KEY ||
        ''
      ).trim();

      let userId = '';
      let requiresEmailVerification = false;

      if (url && anonKey) {
        const publicClient = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: signUpData, error: signUpErr } = await publicClient.auth.signUp({
          email: normalizedEmail,
          password: input.password,
          options: {
            data: { full_name: cleanName },
          },
        });
        if (signUpErr) {
          throw new Error(signUpErr.message);
        }
        if (!signUpData.user) {
          throw new Error('Registration could not be completed. Please try again.');
        }
        userId = signUpData.user.id;
        // If identities array is empty in Supabase, email already exists
        if (Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0) {
          throw new Error('An account with this email address already exists.');
        }
        requiresEmailVerification = !signUpData.session;
      } else {
        const { data: created, error: createErr } = await sb.auth.admin.createUser({
          email: normalizedEmail,
          password: input.password,
          email_confirm: true,
          user_metadata: { full_name: cleanName },
        });
        if (createErr || !created.user) {
          throw new Error(createErr?.message || 'Failed to register family account');
        }
        userId = created.user.id;
      }

      // Ensure profiles row exists with strict 'family_member' role (never admin)
      await upsertProfileSafely(sb, {
        id: userId,
        full_name: cleanName,
        email: normalizedEmail,
        role: 'family_member',
      });

      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      let linkedToCalendar = false;

      // If registering with a valid invite token or matching an active pending invitation email, link member
      if (input.inviteToken) {
        try {
          await this.acceptInvitation(input.inviteToken, {
            id: userId,
            full_name: cleanName,
            email: normalizedEmail,
            role: 'family_member',
          });
          linkedToCalendar = true;
        } catch {
          // ignore invalid optional invite token during signup
        }
      } else {
        const { data: invitedByEmail } = await sb
          .from('family_invitations')
          .select('id, status, expires_at, revoked_at')
          .eq('calendar_id', cal.id)
          .ilike('invited_email', normalizedEmail)
          .is('revoked_at', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (
          invitedByEmail &&
          (!invitedByEmail.expires_at ||
            new Date(invitedByEmail.expires_at).getTime() > Date.now())
        ) {
          await sb.from('calendar_members').insert({
            calendar_id: cal.id,
            user_id: userId,
            invitation_id: invitedByEmail.id,
            member_name: cleanName,
            member_email: normalizedEmail,
            role: 'family_member',
            access_status: 'active',
            last_access_at: new Date().toISOString(),
          });
          await sb
            .from('family_invitations')
            .update({
              status: 'accepted',
              accepted_at: new Date().toISOString(),
              last_used_at: new Date().toISOString(),
            })
            .eq('id', invitedByEmail.id);
          linkedToCalendar = true;
        }
      }

      await this.logActivity(cal.id, userId, 'family_account_registered', {
        email: normalizedEmail,
        linkedToCalendar,
      });

      return {
        user: {
          id: userId,
          full_name: cleanName,
          email: normalizedEmail,
          role: 'family_member',
        },
        requiresEmailVerification,
        linkedToCalendar,
      };
    }

    // Local fallback mode
    const db = readLocalDb();
    if (db.users?.some((u) => u.email === normalizedEmail)) {
      throw new Error('An account with this email address already exists.');
    }
    const newUser: InternalUserRecord = {
      id: crypto.randomUUID(),
      full_name: cleanName,
      email: normalizedEmail,
      password_hash: hashSecret(input.password),
      role: 'family_member',
      created_at: new Date().toISOString(),
    };
    db.users = [...(db.users || []), newUser];
    writeLocalDb(db);

    let linkedToCalendar = false;
    if (input.inviteToken) {
      try {
        await this.acceptInvitation(input.inviteToken, {
          id: newUser.id,
          full_name: newUser.full_name,
          email: newUser.email,
          role: 'family_member',
        });
        linkedToCalendar = true;
      } catch {
        // ignore invalid optional invite token
      }
    }

    return {
      user: {
        id: newUser.id,
        full_name: newUser.full_name,
        email: newUser.email,
        role: 'family_member',
      },
      requiresEmailVerification: false,
      linkedToCalendar,
    };
  }

  async verifyUserLogin(email: string, password: string): Promise<UserProfile | null> {
    const normalizedEmail = email.trim().toLowerCase();

    const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD;
    if (envEmail && envPassword && normalizedEmail === envEmail) {
      if (password === envPassword) {
        return {
          id: 'env-admin',
          full_name: 'Calendar Administrator',
          email: envEmail,
          role: 'admin',
        };
      }
      return null;
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data, error } = await sb.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error || !data.user) {
        if (error?.message?.toLowerCase().includes('email not confirmed')) {
          throw new Error('Please confirm your email address before signing in.');
        }
        return null;
      }
      const fallbackName =
        typeof data.user.user_metadata?.full_name === 'string'
          ? data.user.user_metadata.full_name
          : '';
      const profile = await fetchProfileRowById(sb, data.user.id, fallbackName);

      if (!profile) {
        await upsertProfileSafely(
          sb,
          {
            id: data.user.id,
            full_name: fallbackName,
            email: normalizedEmail,
            role: 'family_member',
          },
          'insert'
        );
        return {
          id: data.user.id,
          full_name: fallbackName,
          email: normalizedEmail,
          role: 'family_member',
        };
      }

      return profile;
    }

    const db = readLocalDb();
    const candidates = db.users || (db.admin ? [db.admin] : []);
    const matched = candidates.find((u) => u.email === normalizedEmail);
    if (!matched) return null;
    if (!verifySecret(password, matched.password_hash)) return null;
    return {
      id: matched.id,
      full_name: matched.full_name || '',
      email: matched.email,
      role: normalizeUserRole(matched.role),
      created_at: matched.created_at,
    };
  }

  async verifySupabaseUserToken(jwt: string): Promise<UserProfile | null> {
    const sb = getSupabaseAdminClient();
    if (!sb) return null;
    const { data: userData, error } = await sb.auth.getUser(jwt);
    if (error || !userData.user) return null;

    const fallbackName =
      typeof userData.user.user_metadata?.full_name === 'string'
        ? userData.user.user_metadata.full_name
        : '';
    const profile = await fetchProfileRowById(sb, userData.user.id, fallbackName);
    if (!profile) {
      const email = (userData.user.email || '').trim().toLowerCase();
      if (email) {
        await upsertProfileSafely(
          sb,
          {
            id: userData.user.id,
            full_name: fallbackName,
            email,
            role: 'family_member',
          },
          'insert'
        ).catch(() => {});
      }
      return {
        id: userData.user.id,
        full_name: fallbackName,
        email,
        role: 'family_member',
      };
    }
    return profile;
  }

  async getUserProfile(userId: string): Promise<UserProfile | null> {
    if (userId === 'env-admin' && process.env.ADMIN_EMAIL) {
      return {
        id: 'env-admin',
        full_name: 'Calendar Administrator',
        email: process.env.ADMIN_EMAIL.trim(),
        role: 'admin',
      };
    }
    const sb = getSupabaseAdminClient();
    if (sb) {
      return fetchProfileRowById(sb, userId);
    }
    const db = readLocalDb();
    const user = (db.users || []).find((u) => u.id === userId) || (db.admin?.id === userId ? db.admin : null);
    if (!user) return null;
    return {
      id: user.id,
      full_name: user.full_name || '',
      email: user.email,
      role: normalizeUserRole(user.role),
      created_at: user.created_at,
    };
  }

  async updateUserProfile(
    userId: string,
    updates: { full_name?: string; email?: string }
  ): Promise<UserProfile> {
    if (userId === 'env-admin') {
      throw new Error('Environment-configured administrator profile cannot be edited in UI.');
    }
    const cleanName = updates.full_name !== undefined ? updates.full_name.trim() : undefined;
    const cleanEmail = updates.email !== undefined ? updates.email.trim().toLowerCase() : undefined;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const patch: Record<string, string> = {};
      if (cleanName !== undefined) patch.full_name = cleanName;
      if (cleanEmail !== undefined) {
        const { error: authErr } = await sb.auth.admin.updateUserById(userId, {
          email: cleanEmail,
          email_confirm: true,
        });
        if (authErr) throw new Error(authErr.message);
        patch.email = cleanEmail;
      }
      if (cleanName !== undefined) {
        await sb.auth.admin.updateUserById(userId, {
          user_metadata: { full_name: cleanName },
        });
      }
      if (Object.keys(patch).length > 0) {
        const res1 = await sb
          .from('profiles')
          .update(patch)
          .eq('id', userId)
          .select('id, full_name, email, role, created_at')
          .single();
        if (!res1.error && res1.data) {
          return {
            id: res1.data.id,
            full_name: res1.data.full_name || cleanName || '',
            email: res1.data.email,
            role: normalizeUserRole(res1.data.role),
            created_at: res1.data.created_at,
          };
        }
        if (res1.error && isMissingColumnError(res1.error, 'full_name')) {
          const fallbackPatch = { ...patch };
          delete fallbackPatch.full_name;
          if (Object.keys(fallbackPatch).length > 0) {
            const res2 = await sb.from('profiles').update(fallbackPatch).eq('id', userId);
            if (res2.error) throw new Error(res2.error.message);
          }
        } else if (res1.error) {
          throw new Error(res1.error.message);
        }
      }
      const latest = await fetchProfileRowById(sb, userId, cleanName || '');
      if (!latest) throw new Error('Account profile not found');
      return latest;
    }

    const db = readLocalDb();
    const user = (db.users || []).find((u) => u.id === userId);
    if (!user) throw new Error('Account not found');
    if (cleanName !== undefined) user.full_name = cleanName;
    if (cleanEmail !== undefined) {
      if ((db.users || []).some((u) => u.email === cleanEmail && u.id !== userId)) {
        throw new Error('Email address is already in use');
      }
      user.email = cleanEmail;
    }
    if (db.admin?.id === userId) {
      db.admin.full_name = user.full_name;
      db.admin.email = user.email;
    }
    writeLocalDb(db);
    return {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: normalizeUserRole(user.role),
      created_at: user.created_at,
    };
  }

  async updateUserPassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    if (userId === 'env-admin') {
      throw new Error('Admin password is managed by environment secrets');
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: profile } = await sb
        .from('profiles')
        .select('id, email')
        .eq('id', userId)
        .single();
      if (!profile) throw new Error('Account not found');
      const { error: verifyErr } = await sb.auth.signInWithPassword({
        email: profile.email,
        password: currentPassword,
      });
      if (verifyErr) throw new Error('Current password is incorrect');
      const { error: updErr } = await sb.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (updErr) throw new Error(updErr.message);
      return;
    }

    const db = readLocalDb();
    const user = (db.users || []).find((u) => u.id === userId) || (db.admin?.id === userId ? db.admin : null);
    if (!user) throw new Error('Account not found');
    if (!verifySecret(currentPassword, user.password_hash)) {
      throw new Error('Current password is incorrect');
    }
    user.password_hash = hashSecret(newPassword);
    if (db.admin?.id === userId) db.admin.password_hash = user.password_hash;
    writeLocalDb(db);
  }

  async hasActiveMemberAccess(calendarId: string, userId: string): Promise<boolean> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: member, error: memErr } = await sb
        .from('calendar_members')
        .select('id, access_status, revoked_at, invitation_id')
        .eq('calendar_id', calendarId)
        .eq('user_id', userId)
        .eq('access_status', 'active')
        .is('revoked_at', null)
        .limit(1)
        .maybeSingle();
      if (memErr) {
        if (isMissingTableError(memErr)) return false;
        throw new Error(memErr.message);
      }
      if (!member) return false;
      if (member.invitation_id) {
        const { data: inv, error: invErr } = await sb
          .from('family_invitations')
          .select('revoked_at, status, expires_at')
          .eq('id', member.invitation_id)
          .maybeSingle();
        if (!invErr && inv) {
          if (inv.revoked_at || inv.status === 'revoked') return false;
          if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
        }
      }
      return true;
    }

    const db = readLocalDb();
    return Boolean(
      db.members?.some(
        (m) =>
          m.calendar_id === calendarId &&
          m.user_id === userId &&
          m.access_status === 'active' &&
          !m.revoked_at
      )
    );
  }

  // ---------------------------------------------------------------------------
  // Calendar Seed & Settings
  // ---------------------------------------------------------------------------
  private async ensureSupabaseCalendarSeeded(sb: SupabaseClient): Promise<InternalCalendarRecord> {
    const { data: existing } = await sb
      .from('calendars')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existing) {
      return existing as InternalCalendarRecord;
    }

    const { calendar, days } = createInitialCalendarAndDays();
    const { data: inserted, error } = await sb
      .from('calendars')
      .insert({
        baby_name: calendar.baby_name,
        calendar_title: calendar.calendar_title,
        calendar_year: calendar.calendar_year,
        start_date: calendar.start_date,
        end_date: calendar.end_date,
        timezone: calendar.timezone,
        total_days: calendar.total_days,
        hero_title: calendar.hero_title,
        hero_subtitle: calendar.hero_subtitle,
        countdown_visible: calendar.countdown_visible,
        music_enabled: calendar.music_enabled,
        snow_enabled: calendar.snow_enabled,
        public_calendar_enabled: calendar.public_calendar_enabled,
        access_mode: calendar.access_mode,
        is_active: true,
      })
      .select('*')
      .single();

    if (error || !inserted) {
      const msg = error?.message || 'Failed to initialize calendar in Supabase';
      if (msg.includes('schema cache') || msg.includes('does not exist')) {
        throw new Error(
          'Supabase database tables are not created yet. Run migrations 004 and 005 in your Supabase SQL Editor.'
        );
      }
      throw new Error(msg);
    }

    const dayRows = days.map((d) => ({
      calendar_id: inserted.id,
      day_number: d.day_number,
      scheduled_date: d.scheduled_date,
      status: 'empty',
    }));
    await sb.from('calendar_days').insert(dayRows);
    return inserted as InternalCalendarRecord;
  }

  async getCalendarSettings(): Promise<CalendarSettings> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { family_password_hash, ...rest } = cal;
      return { ...rest, has_family_password: Boolean(family_password_hash) };
    }
    const db = readLocalDb();
    const { family_password_hash, ...rest } = db.calendar;
    return { ...rest, has_family_password: Boolean(family_password_hash) };
  }

  async verifyFamilyPassword(password: string): Promise<{ valid: boolean; calendarId: string }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      if (!cal.family_password_hash) return { valid: false, calendarId: cal.id };
      return { valid: verifySecret(password, cal.family_password_hash), calendarId: cal.id };
    }
    const db = readLocalDb();
    if (!db.calendar.family_password_hash) return { valid: false, calendarId: db.calendar.id };
    return {
      valid: verifySecret(password, db.calendar.family_password_hash),
      calendarId: db.calendar.id,
    };
  }

  // ---------------------------------------------------------------------------
  // Private Family Invitations & Member Access Verification
  // ---------------------------------------------------------------------------
  async previewInvitation(rawToken: string): Promise<InvitationPreviewResponse> {
    const cleanToken = rawToken.trim();
    const tokenHash = sha256Hex(cleanToken);
    const sb = getSupabaseAdminClient();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: inv } = await sb
        .from('family_invitations')
        .select('id, calendar_id, invited_name, status, expires_at, revoked_at, max_uses, use_count')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (!inv || inv.calendar_id !== cal.id) {
        return {
          valid: false,
          reason: 'invalid',
          invited_name: '',
          calendar_title: cal.calendar_title,
          baby_name: cal.baby_name,
          calendar_year: cal.calendar_year,
          expires_at: null,
        };
      }

      let reason: InvitationPreviewResponse['reason'] = 'valid';
      if (inv.revoked_at || inv.status === 'revoked') {
        reason = 'revoked';
      } else if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
        reason = 'expired';
      } else if (inv.use_count >= inv.max_uses) {
        reason = 'exhausted';
      }

      return {
        valid: reason === 'valid',
        reason,
        invited_name: inv.invited_name || '',
        calendar_title: cal.calendar_title,
        baby_name: cal.baby_name,
        calendar_year: cal.calendar_year,
        expires_at: inv.expires_at,
      };
    }

    const db = readLocalDb();
    const cal = db.calendar;
    const inv = (db.familyInvitations || []).find((i) => i.token_hash === tokenHash);
    if (!inv || inv.calendar_id !== cal.id) {
      return {
        valid: false,
        reason: 'invalid',
        invited_name: '',
        calendar_title: cal.calendar_title,
        baby_name: cal.baby_name,
        calendar_year: cal.calendar_year,
        expires_at: null,
      };
    }

    let reason: InvitationPreviewResponse['reason'] = 'valid';
    if (inv.revoked_at || inv.status === 'revoked') {
      reason = 'revoked';
    } else if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
      reason = 'expired';
    } else if (inv.use_count >= inv.max_uses) {
      reason = 'exhausted';
    }

    return {
      valid: reason === 'valid',
      reason,
      invited_name: inv.invited_name || '',
      calendar_title: cal.calendar_title,
      baby_name: cal.baby_name,
      calendar_year: cal.calendar_year,
      expires_at: inv.expires_at,
    };
  }

  async acceptInvitation(
    rawToken: string,
    authenticatedUser?: UserProfile | null
  ): Promise<{
    calendarId: string;
    invitationId: string;
    memberId: string;
    invitedName: string;
  }> {
    const cleanToken = rawToken.trim();
    const tokenHash = sha256Hex(cleanToken);
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: inv } = await sb
        .from('family_invitations')
        .select('*')
        .eq('token_hash', tokenHash)
        .maybeSingle();

      if (!inv || inv.calendar_id !== cal.id) {
        throw new Error('This invitation link is invalid.');
      }
      if (inv.revoked_at || inv.status === 'revoked') {
        throw new Error('This invitation link has been revoked by the parents.');
      }
      if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
        await sb.from('family_invitations').update({ status: 'expired' }).eq('id', inv.id);
        throw new Error('This invitation link has expired.');
      }
      if (inv.use_count >= inv.max_uses) {
        throw new Error('This invitation link has reached its maximum number of uses.');
      }

      const nextUseCount = (inv.use_count || 0) + 1;
      await sb
        .from('family_invitations')
        .update({
          status: 'accepted',
          accepted_at: inv.accepted_at || now,
          last_used_at: now,
          use_count: nextUseCount,
        })
        .eq('id', inv.id);

      const memberName = authenticatedUser?.full_name || inv.invited_name || 'Family Guest';
      const memberEmail = authenticatedUser?.email || inv.invited_email || '';

      // Reuse existing active member row for same user or invitation where possible
      let existingMemberQuery = sb
        .from('calendar_members')
        .select('id, access_status')
        .eq('calendar_id', cal.id)
        .eq('invitation_id', inv.id)
        .is('revoked_at', null);

      if (authenticatedUser?.id) {
        existingMemberQuery = existingMemberQuery.eq('user_id', authenticatedUser.id);
      }

      const { data: existingMember } = await existingMemberQuery.limit(1).maybeSingle();
      let memberId = '';

      if (existingMember) {
        memberId = existingMember.id;
        await sb
          .from('calendar_members')
          .update({
            last_access_at: now,
            member_name: memberName,
            member_email: memberEmail,
            access_status: 'active',
          })
          .eq('id', existingMember.id);
      } else {
        const { data: createdMember, error: memErr } = await sb
          .from('calendar_members')
          .insert({
            calendar_id: cal.id,
            user_id: authenticatedUser?.id || null,
            invitation_id: inv.id,
            member_name: memberName,
            member_email: memberEmail,
            role: 'family_member',
            access_status: 'active',
            last_access_at: now,
          })
          .select('id')
          .single();
        if (memErr || !createdMember) {
          throw new Error(memErr?.message || 'Failed to register family access');
        }
        memberId = createdMember.id;
      }

      await this.logActivity(cal.id, authenticatedUser?.id || null, 'invitation_accepted', {
        invitationId: inv.id,
        invitedName: memberName,
      });

      return {
        calendarId: cal.id,
        invitationId: inv.id,
        memberId,
        invitedName: memberName,
      };
    }

    // Local mode
    const db = readLocalDb();
    const cal = db.calendar;
    const inv = (db.familyInvitations || []).find((i) => i.token_hash === tokenHash);
    if (!inv || inv.calendar_id !== cal.id) {
      throw new Error('This invitation link is invalid.');
    }
    if (inv.revoked_at || inv.status === 'revoked') {
      throw new Error('This invitation link has been revoked by the parents.');
    }
    if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
      inv.status = 'expired';
      writeLocalDb(db);
      throw new Error('This invitation link has expired.');
    }
    if (inv.use_count >= inv.max_uses) {
      throw new Error('This invitation link has reached its maximum number of uses.');
    }

    inv.status = 'accepted';
    inv.accepted_at = inv.accepted_at || now;
    inv.last_used_at = now;
    inv.use_count += 1;

    const memberName = authenticatedUser?.full_name || inv.invited_name || 'Family Guest';
    const memberEmail = authenticatedUser?.email || inv.invited_email || '';
    const existingMem = (db.members || []).find(
      (m) =>
        m.calendar_id === cal.id &&
        m.invitation_id === inv.id &&
        !m.revoked_at &&
        (!authenticatedUser?.id || m.user_id === authenticatedUser.id)
    );

    let memberId = '';
    if (existingMem) {
      memberId = existingMem.id;
      existingMem.last_access_at = now;
      existingMem.access_status = 'active';
      existingMem.member_name = memberName;
      existingMem.member_email = memberEmail;
    } else {
      memberId = crypto.randomUUID();
      db.members = [
        ...(db.members || []),
        {
          id: memberId,
          calendar_id: cal.id,
          user_id: authenticatedUser?.id || null,
          invitation_id: inv.id,
          member_name: memberName,
          member_email: memberEmail,
          role: 'family_member',
          access_status: 'active',
          last_access_at: now,
          revoked_at: null,
          created_at: now,
        },
      ];
    }

    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: authenticatedUser?.id || null,
        calendar_id: cal.id,
        action: 'invitation_accepted',
        details: { invitationId: inv.id, invitedName: memberName },
        created_at: now,
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);

    writeLocalDb(db);
    return {
      calendarId: cal.id,
      invitationId: inv.id,
      memberId,
      invitedName: memberName,
    };
  }

  /**
   * Server-side session revocation check executed on every protected calendar/media request.
   */
  async verifyActiveInviteSession(
    calendarId: string,
    invitationId?: string,
    memberId?: string
  ): Promise<boolean> {
    const sb = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      if (calendarId !== cal.id) return false;

      if (invitationId) {
        const { data: inv } = await sb
          .from('family_invitations')
          .select('id, status, revoked_at, expires_at')
          .eq('id', invitationId)
          .eq('calendar_id', cal.id)
          .maybeSingle();
        if (!inv || inv.revoked_at || inv.status === 'revoked') return false;
        if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
      }

      if (memberId) {
        const { data: mem } = await sb
          .from('calendar_members')
          .select('id, access_status, revoked_at')
          .eq('id', memberId)
          .eq('calendar_id', cal.id)
          .maybeSingle();
        if (!mem || mem.revoked_at || mem.access_status !== 'active') return false;
        await sb.from('calendar_members').update({ last_access_at: nowIso }).eq('id', mem.id);
      }

      return Boolean(invitationId || memberId);
    }

    const db = readLocalDb();
    if (calendarId !== db.calendar.id) return false;

    if (invitationId) {
      const inv = (db.familyInvitations || []).find(
        (i) => i.id === invitationId && i.calendar_id === calendarId
      );
      if (!inv || inv.revoked_at || inv.status === 'revoked') return false;
      if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return false;
    }

    if (memberId) {
      const mem = (db.members || []).find(
        (m) => m.id === memberId && m.calendar_id === calendarId
      );
      if (!mem || mem.revoked_at || mem.access_status !== 'active') return false;
      mem.last_access_at = nowIso;
      writeLocalDb(db);
    }

    return Boolean(invitationId || memberId);
  }

  // ---------------------------------------------------------------------------
  // Signed Media URLs & Admin Day Operations
  // ---------------------------------------------------------------------------
  private async batchSignSupabaseDays(
    sb: SupabaseClient,
    days: CalendarDayAdmin[]
  ): Promise<CalendarDayAdmin[]> {
    const allPaths = Array.from(new Set(days.flatMap((d) => collectDisplayPaths(d))));
    const urlMap = new Map<string, string>();
    const bucket = getStorageBucketName();

    if (allPaths.length > 0) {
      const CHUNK_SIZE = 200;
      for (let i = 0; i < allPaths.length; i += CHUNK_SIZE) {
        const chunk = allPaths.slice(i, i + CHUNK_SIZE);
        const { data } = await sb.storage.from(bucket).createSignedUrls(chunk, 900);
        for (const item of data || []) {
          if (item.path && item.signedUrl) {
            urlMap.set(item.path, item.signedUrl);
          }
        }
      }
    }

    return days.map((day) => {
      let variants: SignedImageVariantsMap | null = null;
      if (day.image_variants && Object.keys(day.image_variants).length > 0) {
        variants = {};
        for (const [tierKey, entry] of Object.entries(day.image_variants) as Array<
          [ImageVariantTier, NonNullable<StoredImageVariantsMap[ImageVariantTier]>]
        >) {
          if (!entry) continue;
          const fallbackUrl = urlMap.get(entry.fallback) || '';
          if (!fallbackUrl) continue;
          variants[tierKey] = {
            width: entry.width,
            height: entry.height,
            avif_url: entry.avif ? urlMap.get(entry.avif) || null : null,
            webp_url: entry.webp ? urlMap.get(entry.webp) || null : null,
            fallback_url: fallbackUrl,
            fallback_mime: entry.fallback_mime,
          };
        }
      }

      return {
        ...day,
        photo_url: day.storage_path ? urlMap.get(day.storage_path) || null : null,
        thumbnail_url: day.thumbnail_path ? urlMap.get(day.thumbnail_path) || null : null,
        variants,
      };
    });
  }

  async getSignedUrlForDay(
    day: CalendarDayAdmin,
    scope: 'public' | 'admin'
  ): Promise<{
    photo_url: string | null;
    thumbnail_url: string | null;
    variants: SignedImageVariantsMap | null;
  }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const [signed] = await this.batchSignSupabaseDays(sb, [day]);
      return {
        photo_url: signed?.photo_url || null,
        thumbnail_url: signed?.thumbnail_url || null,
        variants: signed?.variants || null,
      };
    }

    return buildLocalSignedDayUrls(day, scope);
  }

  async getAdminDays(): Promise<CalendarDayAdmin[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data, error } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id)
        .order('day_number', { ascending: true });
      if (error) throw new Error(error.message);
      const rows = (data || []) as CalendarDayAdmin[];
      return this.batchSignSupabaseDays(sb, rows);
    }

    const db = readLocalDb();
    const sorted = [...db.days].sort((a, b) => a.day_number - b.day_number);
    return sorted.map((row) => ({
      ...row,
      ...buildLocalSignedDayUrls(row, 'admin'),
    }));
  }

  async getAdminDayById(dayId: string): Promise<CalendarDayAdmin | null> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data } = await sb.from('calendar_days').select('*').eq('id', dayId).maybeSingle();
      return (data as CalendarDayAdmin) || null;
    }
    const db = readLocalDb();
    return db.days.find((d) => d.id === dayId) || null;
  }

  async getDashboardStats(): Promise<DashboardStats> {
    const [days, invitations, members] = await Promise.all([
      this.getAdminDays(),
      this.listFamilyInvitations(),
      this.listCalendarMembers(),
    ]);
    const totalDays = days.length;
    const uploadedPhotos = days.filter((d) => Boolean(d.storage_path)).length;
    const publishedDays = days.filter((d) => d.status === 'published').length;
    const scheduledDays = days.filter((d) => d.status === 'scheduled').length;
    const draftDays = days.filter((d) => d.status === 'draft').length;
    const emptyDays = days.filter((d) => d.status === 'empty').length;
    const readyCount = publishedDays + scheduledDays;
    const completionPercent = totalDays > 0 ? Math.round((readyCount / totalDays) * 100) : 0;

    const invitedMembersCount = invitations.filter((i) => i.status !== 'revoked').length;
    const acceptedInvitationsCount = invitations.filter((i) => i.status === 'accepted').length;
    const activeMembersCount = members.filter((m) => m.access_status === 'active').length;

    return {
      totalDays,
      uploadedPhotos,
      publishedDays,
      scheduledDays,
      draftDays,
      emptyDays,
      completionPercent,
      invitedMembersCount,
      acceptedInvitationsCount,
      activeMembersCount,
      storageBackend: isSupabaseBackendConfigured() ? 'supabase' : 'local',
    };
  }

  async updateDayContent(
    dayNumber: number,
    updates: {
      photo_title?: string;
      message?: string;
      caption?: string;
      scheduled_date?: string;
      status?: DayStatus;
    },
    actorUserId?: string
  ): Promise<CalendarDayAdmin> {
    const sb = getSupabaseAdminClient();
    const now = new Date().toISOString();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: existing } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id)
        .eq('day_number', dayNumber)
        .single();
      if (!existing) throw new Error('Calendar day not found');

      const nextStatus = updates.status ?? existing.status;
      const published_at =
        nextStatus === 'published' ? existing.published_at || now : existing.published_at;

      const { data: updated, error } = await sb
        .from('calendar_days')
        .update({
          photo_title: updates.photo_title ?? existing.photo_title,
          message: updates.message ?? existing.message,
          caption: updates.caption ?? existing.caption,
          scheduled_date: updates.scheduled_date ?? existing.scheduled_date,
          status: nextStatus,
          published_at,
        })
        .eq('id', existing.id)
        .select('*')
        .single();

      if (error || !updated) throw new Error(error?.message || 'Failed to update day');
      await this.logActivity(cal.id, actorUserId || null, 'day_updated', {
        dayNumber,
        status: nextStatus,
      });
      const urls = await this.getSignedUrlForDay(updated as CalendarDayAdmin, 'admin');
      return { ...(updated as CalendarDayAdmin), ...urls };
    }

    const db = readLocalDb();
    const day = db.days.find((d) => d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    if (updates.photo_title !== undefined) day.photo_title = updates.photo_title;
    if (updates.message !== undefined) day.message = updates.message;
    if (updates.caption !== undefined) day.caption = updates.caption;
    if (updates.scheduled_date !== undefined) day.scheduled_date = updates.scheduled_date;
    if (updates.status !== undefined) {
      day.status = updates.status;
      if (updates.status === 'published' && !day.published_at) {
        day.published_at = now;
      }
    }
    day.updated_at = now;
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: actorUserId || null,
        calendar_id: db.calendar.id,
        action: 'day_updated',
        details: { dayNumber, status: day.status },
        created_at: now,
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);
    const urls = await this.getSignedUrlForDay(day, 'admin');
    return { ...day, ...urls };
  }

  async uploadDayPhoto(
    dayNumber: number,
    rawBuffer: Buffer,
    metadata?: {
      photo_title?: string;
      message?: string;
      caption?: string;
      status?: DayStatus;
      allowDuplicate?: boolean;
    },
    actorUserId?: string
  ): Promise<{ day: CalendarDayAdmin; duplicateOfDay: number | null }> {
    const processed = await processUploadedImage(rawBuffer);
    const now = new Date().toISOString();
    const uniquePrefix = `day-${String(dayNumber).padStart(2, '0')}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const originalStoragePath = `${uniquePrefix}-original.${processed.originalExt}`;

    const variantUploads: Array<{ path: string; buffer: Buffer; contentType: string }> = [
      {
        path: originalStoragePath,
        buffer: processed.originalBuffer,
        contentType: processed.originalMime,
      },
    ];

    const imageVariants: StoredImageVariantsMap = {};
    for (const v of processed.variants) {
      const entry: NonNullable<StoredImageVariantsMap[ImageVariantTier]> = {
        width: v.width,
        height: v.height,
        fallback: `${uniquePrefix}-${v.tier}.${v.fallbackExt}`,
        fallback_mime: v.fallbackMime,
      };
      variantUploads.push({
        path: entry.fallback,
        buffer: v.fallback,
        contentType: v.fallbackMime,
      });

      if (v.avif) {
        entry.avif = `${uniquePrefix}-${v.tier}.avif`;
        variantUploads.push({
          path: entry.avif,
          buffer: v.avif,
          contentType: 'image/avif',
        });
      }
      if (v.webp) {
        entry.webp = `${uniquePrefix}-${v.tier}.webp`;
        variantUploads.push({
          path: entry.webp,
          buffer: v.webp,
          contentType: 'image/webp',
        });
      }
      imageVariants[v.tier] = entry;
    }

    const thumbVariant = imageVariants.thumb_320 || imageVariants.small_640 || Object.values(imageVariants)[0];
    const fullVariant =
      imageVariants.desktop_1920 ||
      imageVariants.tablet_1440 ||
      imageVariants.mobile_1080 ||
      imageVariants.small_640 ||
      thumbVariant;

    const fullStoragePath = fullVariant?.fallback || originalStoragePath;
    const thumbStoragePath = thumbVariant?.fallback || fullStoragePath;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: allDays, error: daysErr } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id);
      if (daysErr) throw new Error(daysErr.message);

      const dup = (allDays || []).find(
        (d) => d.file_hash === processed.fileHash && d.day_number !== dayNumber
      );
      if (dup && !metadata?.allowDuplicate) {
        throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
      }

      const target = (allDays || []).find((d) => d.day_number === dayNumber) as
        | CalendarDayAdmin
        | undefined;
      if (!target) throw new Error('Calendar day not found');

      const bucket = getStorageBucketName();
      await ensurePrivateStorageBucket(sb, bucket);

      await Promise.all(
        variantUploads.map(async (item) => {
          const { error: upErr } = await sb.storage.from(bucket).upload(item.path, item.buffer, {
            contentType: item.contentType,
            upsert: false,
          });
          if (upErr) throw new Error(upErr.message);
        })
      );

      const toRemove = collectDayVariantPaths(target);
      if (toRemove.length > 0) {
        await sb.storage.from(bucket).remove(toRemove).catch(() => {});
      }

      const nextStatus: DayStatus =
        metadata?.status || (target.status === 'empty' ? 'draft' : (target.status as DayStatus));
      const basePayload: Record<string, unknown> = {
        storage_path: fullStoragePath,
        thumbnail_path: thumbStoragePath,
        file_hash: processed.fileHash,
        status: nextStatus,
        published_at: nextStatus === 'published' ? target.published_at || now : target.published_at,
      };
      if (metadata?.photo_title !== undefined) basePayload.photo_title = metadata.photo_title;
      if (metadata?.message !== undefined) basePayload.message = metadata.message;
      if (metadata?.caption !== undefined) basePayload.caption = metadata.caption;

      const extendedPayload: Record<string, unknown> = {
        ...basePayload,
        original_path: originalStoragePath,
        original_mime: processed.originalMime,
        image_width: processed.width,
        image_height: processed.height,
        is_animated: processed.isAnimated,
        image_variants: imageVariants,
      };

      let updated: CalendarDayAdmin | null = null;
      const attempt1 = await sb
        .from('calendar_days')
        .update(extendedPayload)
        .eq('id', target.id)
        .select('*')
        .single();

      if (!attempt1.error && attempt1.data) {
        updated = attempt1.data as CalendarDayAdmin;
      } else if (
        isMissingColumnError(attempt1.error, 'image_variants') ||
        isMissingColumnError(attempt1.error, 'original_path')
      ) {
        // Graceful fallback if Migration 006 has not been applied yet on remote DB
        const attempt2 = await sb
          .from('calendar_days')
          .update(basePayload)
          .eq('id', target.id)
          .select('*')
          .single();
        if (attempt2.error || !attempt2.data) {
          throw new Error(attempt2.error?.message || 'Failed to save photo record');
        }
        updated = {
          ...(attempt2.data as CalendarDayAdmin),
          original_path: originalStoragePath,
          original_mime: processed.originalMime,
          image_width: processed.width,
          image_height: processed.height,
          is_animated: processed.isAnimated,
          image_variants: imageVariants,
        };
      } else {
        throw new Error(attempt1.error?.message || 'Failed to save photo record');
      }

      await this.logActivity(cal.id, actorUserId || null, 'photo_uploaded', {
        dayNumber,
        status: nextStatus,
        format: processed.detectedFormat,
        width: processed.width,
        height: processed.height,
      });

      const urls = await this.getSignedUrlForDay(updated, 'admin');
      return {
        day: { ...updated, ...urls },
        duplicateOfDay: dup ? dup.day_number : null,
      };
    }

    const db = readLocalDb();
    const dup = db.days.find(
      (d) => d.file_hash === processed.fileHash && d.day_number !== dayNumber
    );
    if (dup && !metadata?.allowDuplicate) {
      throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
    }

    const day = db.days.find((d) => d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    for (const item of variantUploads) {
      const abs = resolveSafeUploadPath(item.path);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, item.buffer);
    }

    for (const oldPath of collectDayVariantPaths(day)) {
      try {
        const oldAbs = resolveSafeUploadPath(oldPath);
        if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
      } catch {
        // ignore
      }
    }

    day.storage_path = fullStoragePath;
    day.thumbnail_path = thumbStoragePath;
    day.original_path = originalStoragePath;
    day.original_mime = processed.originalMime;
    day.image_width = processed.width;
    day.image_height = processed.height;
    day.is_animated = processed.isAnimated;
    day.image_variants = imageVariants;
    day.file_hash = processed.fileHash;
    if (metadata?.photo_title !== undefined) day.photo_title = metadata.photo_title;
    if (metadata?.message !== undefined) day.message = metadata.message;
    if (metadata?.caption !== undefined) day.caption = metadata.caption;

    const nextStatus: DayStatus =
      metadata?.status || (day.status === 'empty' ? 'draft' : day.status);
    day.status = nextStatus;
    if (nextStatus === 'published' && !day.published_at) {
      day.published_at = now;
    }
    day.updated_at = now;
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: actorUserId || null,
        calendar_id: db.calendar.id,
        action: 'photo_uploaded',
        details: { dayNumber, status: nextStatus, format: processed.detectedFormat },
        created_at: now,
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);

    const urls = buildLocalSignedDayUrls(day, 'admin');
    return { day: { ...day, ...urls }, duplicateOfDay: dup ? dup.day_number : null };
  }

  async deleteDayPhoto(dayNumber: number, actorUserId?: string): Promise<CalendarDayAdmin> {
    const sb = getSupabaseAdminClient();
    const now = new Date().toISOString();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: day } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', cal.id)
        .eq('day_number', dayNumber)
        .single();
      if (!day) throw new Error('Calendar day not found');

      const toRemove = collectDayVariantPaths(day as CalendarDayAdmin);
      if (toRemove.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(toRemove).catch(() => {});
      }

      const nextStatus: DayStatus = day.message?.trim() ? 'draft' : 'empty';
      const baseReset = {
        storage_path: null,
        thumbnail_path: null,
        file_hash: null,
        status: nextStatus,
      };
      const extendedReset = {
        ...baseReset,
        original_path: null,
        original_mime: null,
        image_width: null,
        image_height: null,
        is_animated: false,
        image_variants: null,
      };

      let updated: CalendarDayAdmin | null = null;
      const attempt1 = await sb
        .from('calendar_days')
        .update(extendedReset)
        .eq('id', day.id)
        .select('*')
        .single();

      if (!attempt1.error && attempt1.data) {
        updated = attempt1.data as CalendarDayAdmin;
      } else if (
        isMissingColumnError(attempt1.error, 'image_variants') ||
        isMissingColumnError(attempt1.error, 'original_path')
      ) {
        const attempt2 = await sb
          .from('calendar_days')
          .update(baseReset)
          .eq('id', day.id)
          .select('*')
          .single();
        if (attempt2.error || !attempt2.data) {
          throw new Error(attempt2.error?.message || 'Failed to delete photo');
        }
        updated = attempt2.data as CalendarDayAdmin;
      } else {
        throw new Error(attempt1.error?.message || 'Failed to delete photo');
      }

      await this.logActivity(cal.id, actorUserId || null, 'photo_deleted', { dayNumber });
      return { ...updated, photo_url: null, thumbnail_url: null, variants: null };
    }

    const db = readLocalDb();
    const day = db.days.find((d) => d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    for (const oldPath of collectDayVariantPaths(day)) {
      try {
        const oldAbs = resolveSafeUploadPath(oldPath);
        if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
      } catch {
        // ignore
      }
    }

    day.storage_path = null;
    day.thumbnail_path = null;
    day.original_path = null;
    day.original_mime = null;
    day.image_width = null;
    day.image_height = null;
    day.is_animated = false;
    day.image_variants = null;
    day.file_hash = null;
    day.photo_url = null;
    day.thumbnail_url = null;
    day.variants = null;
    day.status = day.message.trim() ? 'draft' : 'empty';
    day.updated_at = now;
    writeLocalDb(db);
    return { ...day };
  }

  async resetDayContent(dayNumber: number, actorUserId?: string): Promise<CalendarDayAdmin> {
    await this.deleteDayPhoto(dayNumber, actorUserId);
    return this.updateDayContent(
      dayNumber,
      {
        photo_title: '',
        message: '',
        caption: '',
        status: 'empty',
      },
      actorUserId
    );
  }

  async updateSettings(
    input: {
      baby_name?: string;
      calendar_title?: string;
      calendar_year?: number;
      start_date?: string;
      end_date?: string;
      timezone?: string;
      total_days?: number;
      hero_title?: string;
      hero_subtitle?: string;
      countdown_visible?: boolean;
      music_enabled?: boolean;
      snow_enabled?: boolean;
      public_calendar_enabled?: boolean;
      access_mode?: AccessMode;
      new_family_password?: string;
    },
    actorUserId?: string
  ): Promise<CalendarSettings> {
    const now = new Date().toISOString();
    const safeTz = input.timezone ? normalizeTimezone(input.timezone) : undefined;
    const sb = getSupabaseAdminClient();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const patch: Record<string, unknown> = {
        baby_name: input.baby_name ?? cal.baby_name,
        calendar_title: input.calendar_title ?? cal.calendar_title,
        calendar_year: input.calendar_year ?? cal.calendar_year,
        start_date: input.start_date ?? cal.start_date,
        end_date: input.end_date ?? cal.end_date,
        timezone: safeTz ?? cal.timezone,
        total_days: input.total_days ?? cal.total_days,
        hero_title: input.hero_title ?? cal.hero_title,
        hero_subtitle: input.hero_subtitle ?? cal.hero_subtitle,
        countdown_visible: input.countdown_visible ?? cal.countdown_visible,
        music_enabled: input.music_enabled ?? cal.music_enabled,
        snow_enabled: input.snow_enabled ?? cal.snow_enabled,
        public_calendar_enabled: input.public_calendar_enabled ?? cal.public_calendar_enabled,
        access_mode: input.access_mode ?? cal.access_mode,
      };
      if (input.new_family_password && input.new_family_password.trim().length > 0) {
        patch.family_password_hash = hashSecret(input.new_family_password.trim());
      }

      const { data: updated, error } = await sb
        .from('calendars')
        .update(patch)
        .eq('id', cal.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to update settings');

      const targetStart = (updated as InternalCalendarRecord).start_date;
      const targetTotal = Math.min(31, Math.max(1, (updated as InternalCalendarRecord).total_days));
      if (
        (input.start_date && input.start_date !== cal.start_date) ||
        (input.total_days !== undefined && input.total_days !== cal.total_days)
      ) {
        for (let d = 1; d <= targetTotal; d++) {
          await sb.from('calendar_days').upsert(
            {
              calendar_id: cal.id,
              day_number: d,
              scheduled_date: computeScheduledDate(targetStart, d),
            },
            { onConflict: 'calendar_id,day_number' }
          );
        }
        await sb
          .from('calendar_days')
          .delete()
          .eq('calendar_id', cal.id)
          .gt('day_number', targetTotal);
      }

      await this.logActivity(cal.id, actorUserId || null, 'settings_updated', {
        accessMode: (updated as InternalCalendarRecord).access_mode,
      });

      const { family_password_hash, ...rest } = updated as InternalCalendarRecord;
      return { ...rest, has_family_password: Boolean(family_password_hash) };
    }

    const db = readLocalDb();
    const prevStart = db.calendar.start_date;
    const cal = db.calendar;
    if (input.baby_name !== undefined) cal.baby_name = input.baby_name;
    if (input.calendar_title !== undefined) cal.calendar_title = input.calendar_title;
    if (input.calendar_year !== undefined) cal.calendar_year = input.calendar_year;
    if (input.start_date !== undefined) cal.start_date = input.start_date;
    if (input.end_date !== undefined) cal.end_date = input.end_date;
    if (safeTz !== undefined) cal.timezone = safeTz;
    if (input.total_days !== undefined) cal.total_days = Math.min(31, Math.max(1, input.total_days));
    if (input.hero_title !== undefined) cal.hero_title = input.hero_title;
    if (input.hero_subtitle !== undefined) cal.hero_subtitle = input.hero_subtitle;
    if (input.countdown_visible !== undefined) cal.countdown_visible = input.countdown_visible;
    if (input.music_enabled !== undefined) cal.music_enabled = input.music_enabled;
    if (input.snow_enabled !== undefined) cal.snow_enabled = input.snow_enabled;
    if (input.public_calendar_enabled !== undefined) {
      cal.public_calendar_enabled = input.public_calendar_enabled;
    }
    if (input.access_mode !== undefined) cal.access_mode = input.access_mode;
    if (input.new_family_password && input.new_family_password.trim().length > 0) {
      cal.family_password_hash = hashSecret(input.new_family_password.trim());
    }
    cal.updated_at = now;

    for (let d = 1; d <= cal.total_days; d++) {
      let day = db.days.find((x) => x.day_number === d);
      if (!day) {
        day = {
          id: crypto.randomUUID(),
          calendar_id: cal.id,
          day_number: d,
          scheduled_date: computeScheduledDate(cal.start_date, d),
          storage_path: null,
          thumbnail_path: null,
          file_hash: null,
          photo_url: null,
          thumbnail_url: null,
          photo_title: '',
          message: '',
          caption: '',
          status: 'empty',
          published_at: null,
          created_at: now,
          updated_at: now,
        };
        db.days.push(day);
      } else if (input.start_date && input.start_date !== prevStart) {
        day.scheduled_date = computeScheduledDate(cal.start_date, d);
        day.updated_at = now;
      }
    }
    db.days = db.days.filter((d) => d.day_number <= cal.total_days);
    writeLocalDb(db);
    const { family_password_hash, ...rest } = cal;
    return { ...rest, has_family_password: Boolean(family_password_hash) };
  }

  // ---------------------------------------------------------------------------
  // Family Invitations Management (No plaintext tokens stored!)
  // ---------------------------------------------------------------------------
  async listFamilyInvitations(): Promise<FamilyInvitationRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data, error } = await sb
        .from('family_invitations')
        .select(
          'id, calendar_id, invited_name, invited_email, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .eq('calendar_id', cal.id)
        .order('created_at', { ascending: false });
      if (error) {
        if (isMissingTableError(error)) {
          return [];
        }
        throw new Error(error.message);
      }
      return ((data || []) as FamilyInvitationRecord[]).map((row) => ({
        ...row,
        status: computeEffectiveInvitationStatus(row),
      }));
    }

    const db = readLocalDb();
    return [...(db.familyInvitations || [])]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ token_hash: _h, created_by: _cb, ...rest }) => ({
        ...rest,
        status: computeEffectiveInvitationStatus(rest),
      }));
  }

  async createFamilyInvitation(input: {
    invited_name?: string;
    invited_email?: string;
    expires_in_days?: number | null;
    max_uses?: number;
    created_by?: string;
  }): Promise<{ invitation: FamilyInvitationRecord; rawToken: string }> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const now = new Date().toISOString();
    const invitedName = (input.invited_name || '').trim() || 'Family & Friends';
    const invitedEmail = (input.invited_email || '').trim().toLowerCase();
    const maxUses = Math.min(100, Math.max(1, Number(input.max_uses || 10)));
    const expiresAt =
      input.expires_in_days && input.expires_in_days > 0
        ? new Date(Date.now() + input.expires_in_days * 86400 * 1000).toISOString()
        : null;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const validCreatedBy =
        input.created_by && input.created_by !== 'env-admin' ? input.created_by : null;

      const { data, error } = await sb
        .from('family_invitations')
        .insert({
          calendar_id: cal.id,
          invited_name: invitedName,
          invited_email: invitedEmail,
          token_hash: tokenHash,
          token_prefix: tokenPrefix,
          created_by: validCreatedBy,
          status: 'pending',
          expires_at: expiresAt,
          max_uses: maxUses,
          use_count: 0,
        })
        .select(
          'id, calendar_id, invited_name, invited_email, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .single();
      if (error || !data) throw new Error(error?.message || 'Failed to create invitation');

      await this.logActivity(cal.id, validCreatedBy, 'invitation_created', {
        invitedName,
        invitedEmail,
      });

      return { invitation: data as FamilyInvitationRecord, rawToken };
    }

    const db = readLocalDb();
    const record: InternalInvitationRecord = {
      id: crypto.randomUUID(),
      calendar_id: db.calendar.id,
      invited_name: invitedName,
      invited_email: invitedEmail,
      token_hash: tokenHash,
      token_prefix: tokenPrefix,
      created_by: input.created_by || null,
      status: 'pending',
      expires_at: expiresAt,
      accepted_at: null,
      revoked_at: null,
      max_uses: maxUses,
      use_count: 0,
      last_used_at: null,
      created_at: now,
    };
    db.familyInvitations = [record, ...(db.familyInvitations || [])];
    writeLocalDb(db);
    const { token_hash: _h, created_by: _cb, ...rest } = record;
    return { invitation: rest, rawToken };
  }

  async resendFamilyInvitation(
    invitationId: string,
    actorUserId?: string
  ): Promise<{ invitation: FamilyInvitationRecord; rawToken: string }> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const sb = getSupabaseAdminClient();

    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: existing } = await sb
        .from('family_invitations')
        .select('*')
        .eq('id', invitationId)
        .eq('calendar_id', cal.id)
        .single();
      if (!existing) throw new Error('Invitation not found');

      const nextExpiresAt =
        existing.expires_at && new Date(existing.expires_at).getTime() <= Date.now()
          ? new Date(Date.now() + 30 * 86400 * 1000).toISOString()
          : existing.expires_at;

      const { data: updated, error } = await sb
        .from('family_invitations')
        .update({
          token_hash: tokenHash,
          token_prefix: tokenPrefix,
          status: 'pending',
          revoked_at: null,
          expires_at: nextExpiresAt,
        })
        .eq('id', invitationId)
        .select(
          'id, calendar_id, invited_name, invited_email, token_prefix, status, expires_at, accepted_at, revoked_at, max_uses, use_count, last_used_at, created_at'
        )
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to regenerate invitation');

      await this.logActivity(cal.id, actorUserId || null, 'invitation_resent', {
        invitationId,
        invitedName: existing.invited_name,
      });

      return { invitation: updated as FamilyInvitationRecord, rawToken };
    }

    const db = readLocalDb();
    const inv = (db.familyInvitations || []).find((i) => i.id === invitationId);
    if (!inv) throw new Error('Invitation not found');
    inv.token_hash = tokenHash;
    inv.token_prefix = tokenPrefix;
    inv.status = 'pending';
    inv.revoked_at = null;
    if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) {
      inv.expires_at = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
    }
    writeLocalDb(db);
    const { token_hash: _h, created_by: _cb, ...rest } = inv;
    return { invitation: rest, rawToken };
  }

  async revokeFamilyInvitation(invitationId: string, actorUserId?: string): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { error } = await sb
        .from('family_invitations')
        .update({ status: 'revoked', revoked_at: now })
        .eq('id', invitationId)
        .eq('calendar_id', cal.id);
      if (error) throw new Error(error.message);

      // Immediately revoke any calendar_members tied to this invitation
      await sb
        .from('calendar_members')
        .update({ access_status: 'revoked', revoked_at: now })
        .eq('invitation_id', invitationId)
        .eq('calendar_id', cal.id);

      await this.logActivity(cal.id, actorUserId || null, 'invitation_revoked', { invitationId });
      return;
    }

    const db = readLocalDb();
    const inv = (db.familyInvitations || []).find((i) => i.id === invitationId);
    if (!inv) throw new Error('Invitation not found');
    inv.status = 'revoked';
    inv.revoked_at = now;
    for (const mem of db.members || []) {
      if (mem.invitation_id === invitationId) {
        mem.access_status = 'revoked';
        mem.revoked_at = now;
      }
    }
    writeLocalDb(db);
  }

  // ---------------------------------------------------------------------------
  // Family Members Management
  // ---------------------------------------------------------------------------
  async listCalendarMembers(): Promise<CalendarMemberRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const [{ data: members, error }, { data: invs }] = await Promise.all([
        sb
          .from('calendar_members')
          .select('*')
          .eq('calendar_id', cal.id)
          .order('created_at', { ascending: false }),
        sb
          .from('family_invitations')
          .select('id, token_prefix, status, revoked_at, expires_at, use_count, max_uses')
          .eq('calendar_id', cal.id),
      ]);
      if (error) {
        if (isMissingTableError(error)) {
          return [];
        }
        throw new Error(error.message);
      }
      const invMap = new Map((invs || []).map((i) => [i.id, i]));
      return ((members || []) as CalendarMemberRecord[]).map((m) => {
        const inv = m.invitation_id ? invMap.get(m.invitation_id) : null;
        return {
          ...m,
          invitation_prefix: inv?.token_prefix || null,
          invitation_status: inv ? computeEffectiveInvitationStatus(inv) : null,
        };
      });
    }

    const db = readLocalDb();
    const invMap = new Map((db.familyInvitations || []).map((i) => [i.id, i]));
    return [...(db.members || [])]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((m) => {
        const inv = m.invitation_id ? invMap.get(m.invitation_id) : null;
        return {
          ...m,
          invitation_prefix: inv?.token_prefix || null,
          invitation_status: inv ? computeEffectiveInvitationStatus(inv) : null,
        };
      });
  }

  async revokeMemberAccess(memberId: string, actorUserId?: string): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: member } = await sb
        .from('calendar_members')
        .select('id, invitation_id, member_name')
        .eq('id', memberId)
        .eq('calendar_id', cal.id)
        .maybeSingle();
      if (!member) throw new Error('Family member record not found');

      await sb
        .from('calendar_members')
        .update({ access_status: 'revoked', revoked_at: now })
        .eq('id', memberId);

      if (member.invitation_id) {
        await sb
          .from('family_invitations')
          .update({ status: 'revoked', revoked_at: now })
          .eq('id', member.invitation_id);
      }

      await this.logActivity(cal.id, actorUserId || null, 'member_access_revoked', {
        memberId,
        memberName: member.member_name,
      });
      return;
    }

    const db = readLocalDb();
    const member = (db.members || []).find((m) => m.id === memberId);
    if (!member) throw new Error('Family member record not found');
    member.access_status = 'revoked';
    member.revoked_at = now;
    if (member.invitation_id) {
      const inv = (db.familyInvitations || []).find((i) => i.id === member.invitation_id);
      if (inv) {
        inv.status = 'revoked';
        inv.revoked_at = now;
      }
    }
    writeLocalDb(db);
  }

  async removeMember(memberId: string, actorUserId?: string): Promise<void> {
    await this.revokeMemberAccess(memberId, actorUserId);
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      await sb.from('calendar_members').delete().eq('id', memberId).eq('calendar_id', cal.id);
      return;
    }
    const db = readLocalDb();
    db.members = (db.members || []).filter((m) => m.id !== memberId);
    writeLocalDb(db);
  }

  async updateMemberRole(
    memberId: string,
    role: 'parent' | 'family_member',
    actorUserId?: string
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: member } = await sb
        .from('calendar_members')
        .select('id, user_id, member_name')
        .eq('id', memberId)
        .eq('calendar_id', cal.id)
        .maybeSingle();
      if (!member) throw new Error('Family member record not found');

      await sb.from('calendar_members').update({ role }).eq('id', memberId);
      if (member.user_id) {
        await sb
          .from('profiles')
          .update({ role })
          .eq('id', member.user_id)
          .neq('role', 'admin');
      }
      await this.logActivity(cal.id, actorUserId || null, 'member_role_updated', {
        memberId,
        memberName: member.member_name,
        role,
      });
      return;
    }

    const db = readLocalDb();
    const member = (db.members || []).find((m) => m.id === memberId);
    if (!member) throw new Error('Family member record not found');
    member.role = role;
    if (member.user_id) {
      const u = (db.users || []).find((x) => x.id === member.user_id);
      if (u && u.role !== 'admin') u.role = role;
    }
    writeLocalDb(db);
  }

  // ---------------------------------------------------------------------------
  // Activity Logs
  // ---------------------------------------------------------------------------
  async logActivity(
    calendarId: string,
    userId: string | null,
    action: string,
    details: Record<string, unknown> = {}
  ): Promise<void> {
    const sb = getSupabaseAdminClient();
    const safeUserId = userId && userId !== 'env-admin' ? userId : null;
    if (sb) {
      await sb
        .from('activity_logs')
        .insert({
          calendar_id: calendarId,
          user_id: safeUserId,
          action,
          details,
        })
        .then(() => {});
      return;
    }
    const db = readLocalDb();
    db.activityLogs = [
      {
        id: crypto.randomUUID(),
        user_id: safeUserId,
        calendar_id: calendarId,
        action,
        details,
        created_at: new Date().toISOString(),
      },
      ...(db.activityLogs || []),
    ].slice(0, 100);
    writeLocalDb(db);
  }

  async listRecentActivity(limit = 12): Promise<ActivityLogRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data, error } = await sb
        .from('activity_logs')
        .select('*')
        .eq('calendar_id', cal.id)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error && isMissingTableError(error)) return [];
      return (data || []) as ActivityLogRecord[];
    }
    const db = readLocalDb();
    return (db.activityLogs || []).slice(0, limit);
  }

  // ---------------------------------------------------------------------------
  // Public / Family Days with Strict Date & Status Enforcement
  // ---------------------------------------------------------------------------
  async getPublicDaysWithSignedUrls(calendar: CalendarSettings): Promise<CalendarDayAdmin[]> {
    const sb = getSupabaseAdminClient();
    let rawDays: CalendarDayAdmin[];
    if (sb) {
      const { data, error } = await sb
        .from('calendar_days')
        .select('*')
        .eq('calendar_id', calendar.id)
        .order('day_number', { ascending: true });
      if (error) throw new Error(error.message);
      rawDays = (data || []) as CalendarDayAdmin[];
    } else {
      const db = readLocalDb();
      rawDays = [...db.days].sort((a, b) => a.day_number - b.day_number);
    }

    const eligible = rawDays.filter((day) => {
      const unlocked = isDateUnlocked(day.scheduled_date, calendar.timezone);
      return unlocked && (day.status === 'published' || day.status === 'scheduled');
    });

    const signedMap = new Map<number, CalendarDayAdmin>();
    if (eligible.length > 0) {
      const signedList = sb
        ? await this.batchSignSupabaseDays(sb, eligible)
        : eligible.map((d) => ({ ...d, ...buildLocalSignedDayUrls(d, 'public') }));
      for (const s of signedList) {
        signedMap.set(s.day_number, s);
      }
    }

    return rawDays.map((day) => {
      const signed = signedMap.get(day.day_number);
      if (!signed) {
        return {
          ...day,
          photo_url: null,
          thumbnail_url: null,
          variants: null,
        };
      }
      return signed;
    });
  }
}

export { getContentTypeFromPath };

export const repository = new CalendarRepository();
