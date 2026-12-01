import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AccessMode,
  CalendarDayAdmin,
  CalendarSettings,
  DashboardStats,
  DayStatus,
  InvitationLinkRecord,
} from '../src/types/calendar.ts';
import { hashSecret, sha256Hex, signMediaUrl, verifySecret } from './security.ts';
import { computeScheduledDate, isDateUnlocked, normalizeTimezone } from './timezone.ts';

interface InternalAdminRecord {
  id: string;
  email: string;
  password_hash: string;
  role: 'admin';
  created_at: string;
}

interface InternalCalendarRecord extends CalendarSettings {
  family_password_hash: string | null;
  created_at: string;
}

interface InternalInviteRecord extends InvitationLinkRecord {
  calendar_id: string;
  token_hash: string;
}

interface LocalDatabase {
  admin: InternalAdminRecord | null;
  calendar: InternalCalendarRecord;
  days: CalendarDayAdmin[];
  invites: InternalInviteRecord[];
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

async function ensurePrivateStorageBucket(sb: SupabaseClient, bucket: string): Promise<void> {
  const { data } = await sb.storage.getBucket(bucket);
  if (!data) {
    await sb.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 15728640,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    });
  }
}

export function isSupabaseBackendConfigured(): boolean {
  return getSupabaseAdminClient() !== null;
}

function getStorageBucketName(): string {
  return (process.env.SUPABASE_STORAGE_BUCKET || 'advent-photos').trim();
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
    access_mode: 'public',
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
      calendar,
      days,
      invites: [],
    };
    writeLocalDb(initial);
    return initial;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf8');
  return JSON.parse(raw) as LocalDatabase;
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

async function processImageBuffers(rawBuffer: Buffer): Promise<{
  fullBuffer: Buffer;
  thumbBuffer: Buffer;
  fileHash: string;
}> {
  const fileHash = sha256Hex(rawBuffer);
  // Auto-orient according to EXIF, strip sensitive EXIF/GPS metadata, optimize to JPEG
  const fullBuffer = await sharp(rawBuffer)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();

  const thumbBuffer = await sharp(rawBuffer)
    .rotate()
    .resize({ width: 520, height: 520, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();

  return { fullBuffer, thumbBuffer, fileHash };
}

export class CalendarRepository {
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
    const needsSetup = !envAdminConfigured && db.admin === null;
    return { needsSetup, supabaseConfigured: false, envAdminConfigured };
  }

  async claimInitialAdmin(email: string, password: string): Promise<{ id: string; email: string; role: 'admin' }> {
    const envEmail = process.env.ADMIN_EMAIL?.trim();
    const envPassword = process.env.ADMIN_PASSWORD?.trim();
    if (envEmail && envPassword) {
      throw new Error('Admin credentials are already configured via environment variables');
    }

    const normalizedEmail = email.trim().toLowerCase();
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
      });
      if (createErr || !created.user) {
        throw new Error(createErr?.message || 'Failed to create Supabase admin user');
      }
      const { error: profErr } = await sb.from('profiles').upsert({
        id: created.user.id,
        email: normalizedEmail,
        role: 'admin',
      });
      if (profErr) {
        throw new Error(profErr.message);
      }
      return { id: created.user.id, email: normalizedEmail, role: 'admin' };
    }

    const db = readLocalDb();
    if (db.admin !== null) {
      throw new Error('Initial administrator account has already been claimed');
    }
    const admin: InternalAdminRecord = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      password_hash: hashSecret(password),
      role: 'admin',
      created_at: new Date().toISOString(),
    };
    db.admin = admin;
    writeLocalDb(db);
    return { id: admin.id, email: admin.email, role: 'admin' };
  }

  async verifyAdminLogin(email: string, password: string): Promise<{ id: string; email: string; role: 'admin' } | null> {
    const normalizedEmail = email.trim().toLowerCase();

    // Check env-configured credentials first (takes precedence)
    const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const envPassword = process.env.ADMIN_PASSWORD;
    if (envEmail && envPassword) {
      if (normalizedEmail === envEmail && password === envPassword) {
        return { id: 'env-admin', email: envEmail, role: 'admin' };
      }
      return null;
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data, error } = await sb.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (error || !data.user) return null;
      const { data: profile } = await sb
        .from('profiles')
        .select('id, email, role')
        .eq('id', data.user.id)
        .single();
      if (!profile || profile.role !== 'admin') return null;
      return { id: profile.id, email: profile.email, role: 'admin' };
    }

    const db = readLocalDb();
    if (!db.admin) return null;
    if (db.admin.email !== normalizedEmail) return null;
    if (!verifySecret(password, db.admin.password_hash)) return null;
    return { id: db.admin.id, email: db.admin.email, role: 'admin' };
  }

  async verifySupabaseAdminToken(jwt: string): Promise<{ id: string; email: string; role: 'admin' } | null> {
    const sb = getSupabaseAdminClient();
    if (!sb) return null;
    const { data: userData, error } = await sb.auth.getUser(jwt);
    if (error || !userData.user) return null;
    const { data: profile } = await sb
      .from('profiles')
      .select('id, email, role')
      .eq('id', userData.user.id)
      .single();
    if (!profile || profile.role !== 'admin') return null;
    return { id: profile.id, email: profile.email, role: 'admin' };
  }

  async updateAdminPassword(adminId: string, currentPassword: string, newPassword: string): Promise<void> {
    if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
      throw new Error('Admin password is managed by environment secrets');
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data: profile } = await sb
        .from('profiles')
        .select('id, email')
        .eq('id', adminId)
        .single();
      if (!profile) throw new Error('Admin account not found');
      const { error: verifyErr } = await sb.auth.signInWithPassword({
        email: profile.email,
        password: currentPassword,
      });
      if (verifyErr) throw new Error('Current password is incorrect');
      const { error: updErr } = await sb.auth.admin.updateUserById(adminId, {
        password: newPassword,
      });
      if (updErr) throw new Error(updErr.message);
      return;
    }

    const db = readLocalDb();
    if (!db.admin || db.admin.id !== adminId) {
      throw new Error('Admin account not found');
    }
    if (!verifySecret(currentPassword, db.admin.password_hash)) {
      throw new Error('Current password is incorrect');
    }
    db.admin.password_hash = hashSecret(newPassword);
    writeLocalDb(db);
  }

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
          'Supabase database tables are not created yet. Run supabase/migrations/004_complete_schema_and_sync.sql in your Supabase SQL Editor, or add ADVENT_POSTGRES_URL_NON_POOLING to Secrets for automatic migration.'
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

  async verifyFamilyPassword(password: string): Promise<boolean> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      if (!cal.family_password_hash) return false;
      return verifySecret(password, cal.family_password_hash);
    }
    const db = readLocalDb();
    if (!db.calendar.family_password_hash) return false;
    return verifySecret(password, db.calendar.family_password_hash);
  }

  async verifyInviteToken(rawToken: string): Promise<boolean> {
    const tokenHash = sha256Hex(rawToken.trim());
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: invite } = await sb
        .from('invitation_links')
        .select('id, revoked')
        .eq('calendar_id', cal.id)
        .eq('token_hash', tokenHash)
        .maybeSingle();
      if (!invite || invite.revoked) return false;
      await sb.from('invitation_links').update({ last_used_at: new Date().toISOString() }).eq('id', invite.id);
      return true;
    }
    const db = readLocalDb();
    const invite = db.invites.find((i) => i.token_hash === tokenHash && !i.revoked);
    if (!invite) return false;
    invite.last_used_at = new Date().toISOString();
    writeLocalDb(db);
    return true;
  }

  async getSignedUrlForDay(
    day: CalendarDayAdmin,
    scope: 'public' | 'admin'
  ): Promise<{ photo_url: string | null; thumbnail_url: string | null }> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const bucket = getStorageBucketName();
      let photo_url: string | null = null;
      let thumbnail_url: string | null = null;
      if (day.storage_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(day.storage_path, 900);
        photo_url = data?.signedUrl || null;
      }
      if (day.thumbnail_path) {
        const { data } = await sb.storage.from(bucket).createSignedUrl(day.thumbnail_path, 900);
        thumbnail_url = data?.signedUrl || null;
      }
      return { photo_url, thumbnail_url };
    }

    return {
      photo_url: day.storage_path ? signMediaUrl(day.id, 'full', day.storage_path, scope) : null,
      thumbnail_url: day.thumbnail_path ? signMediaUrl(day.id, 'thumb', day.thumbnail_path, scope) : null,
    };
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
      return Promise.all(
        rows.map(async (row) => {
          const urls = await this.getSignedUrlForDay(row, 'admin');
          return { ...row, ...urls };
        })
      );
    }

    const db = readLocalDb();
    const sorted = [...db.days].sort((a, b) => a.day_number - b.day_number);
    return Promise.all(
      sorted.map(async (row) => {
        const urls = await this.getSignedUrlForDay(row, 'admin');
        return { ...row, ...urls };
      })
    );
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
    const days = await this.getAdminDays();
    const totalDays = days.length;
    const uploadedPhotos = days.filter((d) => Boolean(d.storage_path)).length;
    const publishedDays = days.filter((d) => d.status === 'published').length;
    const scheduledDays = days.filter((d) => d.status === 'scheduled').length;
    const draftDays = days.filter((d) => d.status === 'draft').length;
    const emptyDays = days.filter((d) => d.status === 'empty').length;
    const readyCount = publishedDays + scheduledDays;
    const completionPercent = totalDays > 0 ? Math.round((readyCount / totalDays) * 100) : 0;
    return {
      totalDays,
      uploadedPhotos,
      publishedDays,
      scheduledDays,
      draftDays,
      emptyDays,
      completionPercent,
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
    }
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
    }
  ): Promise<{ day: CalendarDayAdmin; duplicateOfDay: number | null }> {
    const { fullBuffer, thumbBuffer, fileHash } = await processImageBuffers(rawBuffer);
    const now = new Date().toISOString();
    const uniqueSuffix = crypto.randomBytes(6).toString('hex');
    const fullStoragePath = `day-${String(dayNumber).padStart(2, '0')}/${Date.now()}-${uniqueSuffix}-full.jpg`;
    const thumbStoragePath = `day-${String(dayNumber).padStart(2, '0')}/${Date.now()}-${uniqueSuffix}-thumb.jpg`;

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data: allDays } = await sb
        .from('calendar_days')
        .select('day_number, file_hash, id, storage_path, thumbnail_path, status, published_at')
        .eq('calendar_id', cal.id);

      const dup = (allDays || []).find(
        (d) => d.file_hash === fileHash && d.day_number !== dayNumber
      );
      if (dup && !metadata?.allowDuplicate) {
        throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
      }

      const target = (allDays || []).find((d) => d.day_number === dayNumber);
      if (!target) throw new Error('Calendar day not found');

      const bucket = getStorageBucketName();
      await ensurePrivateStorageBucket(sb, bucket);
      const { error: up1 } = await sb.storage.from(bucket).upload(fullStoragePath, fullBuffer, {
        contentType: 'image/jpeg',
        upsert: false,
      });
      if (up1) throw new Error(up1.message);

      const { error: up2 } = await sb.storage.from(bucket).upload(thumbStoragePath, thumbBuffer, {
        contentType: 'image/jpeg',
        upsert: false,
      });
      if (up2) throw new Error(up2.message);

      // Remove previous files if replacing
      const toRemove = [target.storage_path, target.thumbnail_path].filter(Boolean) as string[];
      if (toRemove.length > 0) {
        await sb.storage.from(bucket).remove(toRemove);
      }

      const nextStatus: DayStatus =
        metadata?.status || (target.status === 'empty' ? 'draft' : (target.status as DayStatus));
      const updatePayload: Record<string, unknown> = {
        storage_path: fullStoragePath,
        thumbnail_path: thumbStoragePath,
        file_hash: fileHash,
        status: nextStatus,
        published_at: nextStatus === 'published' ? target.published_at || now : target.published_at,
      };
      if (metadata?.photo_title !== undefined) updatePayload.photo_title = metadata.photo_title;
      if (metadata?.message !== undefined) updatePayload.message = metadata.message;
      if (metadata?.caption !== undefined) updatePayload.caption = metadata.caption;

      const { data: updated, error } = await sb
        .from('calendar_days')
        .update(updatePayload)
        .eq('id', target.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to save photo record');

      const urls = await this.getSignedUrlForDay(updated as CalendarDayAdmin, 'admin');
      return {
        day: { ...(updated as CalendarDayAdmin), ...urls },
        duplicateOfDay: dup ? dup.day_number : null,
      };
    }

    // Local persistent storage mode
    const db = readLocalDb();
    const dup = db.days.find((d) => d.file_hash === fileHash && d.day_number !== dayNumber);
    if (dup && !metadata?.allowDuplicate) {
      throw new Error(`DUPLICATE_PHOTO:This photo is already assigned to Day ${dup.day_number}`);
    }

    const day = db.days.find((d) => d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    const fullAbs = resolveSafeUploadPath(fullStoragePath);
    const thumbAbs = resolveSafeUploadPath(thumbStoragePath);
    fs.mkdirSync(path.dirname(fullAbs), { recursive: true });
    fs.writeFileSync(fullAbs, fullBuffer);
    fs.writeFileSync(thumbAbs, thumbBuffer);

    // Delete replaced files safely
    for (const oldPath of [day.storage_path, day.thumbnail_path]) {
      if (oldPath) {
        try {
          const oldAbs = resolveSafeUploadPath(oldPath);
          if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
        } catch {
          // ignore cleanup failure
        }
      }
    }

    day.storage_path = fullStoragePath;
    day.thumbnail_path = thumbStoragePath;
    day.file_hash = fileHash;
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
    writeLocalDb(db);

    const urls = await this.getSignedUrlForDay(day, 'admin');
    return { day: { ...day, ...urls }, duplicateOfDay: dup ? dup.day_number : null };
  }

  async deleteDayPhoto(dayNumber: number): Promise<CalendarDayAdmin> {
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

      const toRemove = [day.storage_path, day.thumbnail_path].filter(Boolean) as string[];
      if (toRemove.length > 0) {
        await sb.storage.from(getStorageBucketName()).remove(toRemove);
      }

      const nextStatus: DayStatus = day.message?.trim() ? 'draft' : 'empty';
      const { data: updated, error } = await sb
        .from('calendar_days')
        .update({
          storage_path: null,
          thumbnail_path: null,
          file_hash: null,
          status: nextStatus,
        })
        .eq('id', day.id)
        .select('*')
        .single();
      if (error || !updated) throw new Error(error?.message || 'Failed to delete photo');
      return { ...(updated as CalendarDayAdmin), photo_url: null, thumbnail_url: null };
    }

    const db = readLocalDb();
    const day = db.days.find((d) => d.day_number === dayNumber);
    if (!day) throw new Error('Calendar day not found');

    for (const oldPath of [day.storage_path, day.thumbnail_path]) {
      if (oldPath) {
        try {
          const oldAbs = resolveSafeUploadPath(oldPath);
          if (fs.existsSync(oldAbs)) fs.unlinkSync(oldAbs);
        } catch {
          // ignore
        }
      }
    }

    day.storage_path = null;
    day.thumbnail_path = null;
    day.file_hash = null;
    day.photo_url = null;
    day.thumbnail_url = null;
    day.status = day.message.trim() ? 'draft' : 'empty';
    day.updated_at = now;
    writeLocalDb(db);
    return { ...day };
  }

  async resetDayContent(dayNumber: number): Promise<CalendarDayAdmin> {
    await this.deleteDayPhoto(dayNumber);
    return this.updateDayContent(dayNumber, {
      photo_title: '',
      message: '',
      caption: '',
      status: 'empty',
    });
  }

  async updateSettings(input: {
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
  }): Promise<CalendarSettings> {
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

      // Recompute day schedule if start_date or total_days changed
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

    // Sync days count & dates if start_date or total_days changed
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

  async listInvites(): Promise<InvitationLinkRecord[]> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data, error } = await sb
        .from('invitation_links')
        .select('id, label, token_prefix, revoked, created_at, last_used_at')
        .eq('calendar_id', cal.id)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as InvitationLinkRecord[];
    }
    const db = readLocalDb();
    return [...db.invites]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ token_hash: _h, calendar_id: _c, ...rest }) => rest);
  }

  async createInvite(label: string): Promise<{ invite: InvitationLinkRecord; rawToken: string }> {
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const now = new Date().toISOString();

    const sb = getSupabaseAdminClient();
    if (sb) {
      const cal = await this.ensureSupabaseCalendarSeeded(sb);
      const { data, error } = await sb
        .from('invitation_links')
        .insert({
          calendar_id: cal.id,
          label: label.trim() || 'Family Invitation',
          token_hash: tokenHash,
          token_prefix: tokenPrefix,
        })
        .select('id, label, token_prefix, revoked, created_at, last_used_at')
        .single();
      if (error || !data) throw new Error(error?.message || 'Failed to create invite');
      return { invite: data as InvitationLinkRecord, rawToken };
    }

    const db = readLocalDb();
    const record: InternalInviteRecord = {
      id: crypto.randomUUID(),
      calendar_id: db.calendar.id,
      label: label.trim() || 'Family Invitation',
      token_hash: tokenHash,
      token_prefix: tokenPrefix,
      revoked: false,
      created_at: now,
      last_used_at: null,
    };
    db.invites.push(record);
    writeLocalDb(db);
    const { token_hash: _h, calendar_id: _c, ...rest } = record;
    return { invite: rest, rawToken };
  }

  async revokeInvite(inviteId: string): Promise<void> {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const { error } = await sb
        .from('invitation_links')
        .update({ revoked: true })
        .eq('id', inviteId);
      if (error) throw new Error(error.message);
      return;
    }
    const db = readLocalDb();
    const invite = db.invites.find((i) => i.id === inviteId);
    if (!invite) throw new Error('Invitation link not found');
    invite.revoked = true;
    writeLocalDb(db);
  }

  // Automatic scheduled-to-published promotion check when scheduled_date arrives
  async getPublicDaysWithSignedUrls(calendar: CalendarSettings): Promise<CalendarDayAdmin[]> {
    const days = await this.getAdminDays();
    return Promise.all(
      days.map(async (day) => {
        const unlocked = isDateUnlocked(day.scheduled_date, calendar.timezone);
        // Treat 'scheduled' whose date has arrived as published/available automatically,
        // or 'published' whose date has arrived
        const isEligible =
          unlocked && (day.status === 'published' || day.status === 'scheduled');
        if (!isEligible) {
          return {
            ...day,
            photo_url: null,
            thumbnail_url: null,
          };
        }
        const urls = await this.getSignedUrlForDay(day, 'public');
        return { ...day, ...urls };
      })
    );
  }
}

export const repository = new CalendarRepository();
