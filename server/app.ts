import dotenv from 'dotenv';

dotenv.config({ path: ['.env.development.local', '.env'] });

import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import type {
  AccessMode,
  DayStatus,
  ImageVariantTier,
  PublicCalendarDay,
  PublicCalendarResponse,
  UserProfile,
} from '../src/types/calendar.ts';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  ALLOWED_UPLOAD_MIME_SET,
  getContentTypeFromPath,
  MAX_IMAGE_FILE_SIZE_BYTES,
} from './images.ts';
import { ensureSupabaseSchemaMigrated } from './migrate.ts';
import {
  checkRateLimit,
  signToken,
  verifyMediaSignature,
  verifyToken,
  type TokenPayload,
} from './security.ts';
import { isSupabaseBackendConfigured, repository, resolveSafeUploadPath } from './store.ts';
import { getTodayInTimezone, isDateUnlocked, isTodayInTimezone } from './timezone.ts';

interface AuthenticatedRequest extends Request {
  authUser?: UserProfile;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_FILE_SIZE_BYTES, // 20 MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (ALLOWED_UPLOAD_MIME_SET.has(mime) || ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
      cb(null, true);
      return;
    }
    cb(
      new Error(
        'Unsupported file format. Please upload JPG, PNG, WEBP, HEIC, HEIF, AVIF, GIF, BMP, or TIFF images.'
      )
    );
  },
});

const AUTH_COOKIE_NAME = 'lm_admin_session';
const FAMILY_COOKIE_NAME = 'lm_family_session';

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = req.headers['x-forwarded-proto'];
  const protoStr = Array.isArray(xfProto) ? xfProto[0] : xfProto;
  if (req.secure || (protoStr && protoStr.split(',')[0].trim().toLowerCase() === 'https')) {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin === 'string' && origin.startsWith('https://')) {
    return true;
  }
  if ((process.env.APP_URL || '').startsWith('https://')) {
    return true;
  }
  return false;
}

function cookieOptions(req: Request, maxAgeMs: number) {
  const isHttps = isHttpsRequest(req);
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    partitioned: isHttps,
    maxAge: maxAgeMs,
    path: '/',
  };
}

function clearCookieHelper(req: Request, res: Response, name: string): void {
  const isHttps = isHttpsRequest(req);
  res.clearCookie(name, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
  });
}

function extractAuthTokenCandidates(req: Request): {
  tokens: string[];
  hasAuthCookie: boolean;
} {
  const tokens: string[] = [];
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice(7).trim();
    if (bearer) tokens.push(bearer);
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  const cookieToken = cookies?.[AUTH_COOKIE_NAME]?.trim() || '';
  if (cookieToken && !tokens.includes(cookieToken)) {
    tokens.push(cookieToken);
  }
  return { tokens, hasAuthCookie: Boolean(cookieToken) };
}

function extractFamilyToken(req: Request): string | null {
  const headerToken = req.headers['x-family-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  if (cookies && cookies[FAMILY_COOKIE_NAME]) {
    return cookies[FAMILY_COOKIE_NAME];
  }
  return null;
}

async function resolveAuthenticatedUser(req: Request): Promise<UserProfile | null> {
  const { tokens } = extractAuthTokenCandidates(req);
  if (tokens.length === 0) return null;

  let lastDbError: Error | null = null;

  for (const token of tokens) {
    const localPayload = verifyToken(token);
    if (localPayload && ['admin', 'parent', 'family_member'].includes(localPayload.role)) {
      try {
        const profile = await repository.getUserProfile(localPayload.sub);
        if (profile) return profile;
      } catch (err) {
        lastDbError = err as Error;
      }
      continue;
    }

    if (isSupabaseBackendConfigured()) {
      try {
        const sbUser = await repository.verifySupabaseUserToken(token);
        if (sbUser) return sbUser;
      } catch (err) {
        lastDbError = err as Error;
      }
    }
  }

  if (lastDbError) {
    throw lastDbError;
  }

  return null;
}

async function resolveValidFamilySession(
  req: Request,
  res: Response,
  calendarId: string
): Promise<{ valid: boolean; reason?: string; payload?: TokenPayload }> {
  const rawToken = extractFamilyToken(req);
  if (!rawToken) return { valid: false };

  const payload = verifyToken(rawToken);
  if (!payload || (payload.role !== 'family' && payload.role !== 'family_member')) {
    clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
    return { valid: false, reason: 'invalid' };
  }

  // Enforce strict calendar scope: token cannot unlock a different calendar ID
  if (payload.calendarId && payload.calendarId !== calendarId) {
    return { valid: false, reason: 'invalid_calendar' };
  }

  // If invite-backed session, verify live revocation & expiration in DB on every request
  if (payload.invitationId || payload.memberId) {
    const stillActive = await repository.verifyActiveInviteSession(
      calendarId,
      payload.invitationId,
      payload.memberId
    );
    if (!stillActive) {
      clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
      return { valid: false, reason: 'revoked' };
    }
  }

  return { valid: true, payload };
}

async function requireAuthenticated(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

async function requireStudioRead(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized. Please sign in.' });
      return;
    }
    if (user.role !== 'admin' && user.role !== 'parent') {
      res.status(403).json({ error: 'Forbidden: administrator or parent access required.' });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

async function requireAdminOnly(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized. Please sign in as administrator.' });
      return;
    }
    if (user.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: only administrators can perform this action.' });
      return;
    }
    req.authUser = user;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

let migrationOncePromise: Promise<void> | null = null;
function runMigrationOnce(): Promise<void> {
  if (!migrationOncePromise) {
    migrationOncePromise = ensureSupabaseSchemaMigrated().catch((err) => {
      migrationOncePromise = null;
      throw err;
    });
  }
  return migrationOncePromise;
}

export async function createApiApp(): Promise<Express> {
  // Start schema check/migration in background so port binding & health checks never block
  void runMigrationOnce().catch((err) => {
    console.warn('Background schema migration skipped:', (err as Error).message);
  });

  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // CSRF defense on mutating API routes
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
      const originMatchesHost = origin && host ? origin.includes(host) : false;
      if (!hasCustomHeader && !originMatchesHost) {
        res.status(403).json({ error: 'Forbidden: missing request verification header.' });
        return;
      }
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // Health Check & Runtime Public Supabase Config (Instant response)
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: isSupabaseBackendConfigured() ? 'supabase' : 'local',
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/config/public', (_req, res) => {
    const projectRef = (process.env.ADVENT_SUPABASE_PROJECT_REF || '').trim();
    const supabaseUrl = (
      process.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL ||
      process.env.ADVENT_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      (projectRef ? `https://${projectRef}.supabase.co` : '')
    ).trim();
    const supabaseAnonKey = (
      process.env.NEXT_PUBLIC_ADVENT_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_ADVENT_SUPABASE_PUBLISHABLE_KEY ||
      process.env.ADVENT_SUPABASE_PUBLISHABLE_KEY ||
      process.env.ADVENT_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();
    res.json({ supabaseUrl, supabaseAnonKey });
  });

  // Ensure any DB-backed API call waits for migration check if still in progress
  app.use('/api', (_req, _res, next) => {
    runMigrationOnce()
      .then(() => next())
      .catch(() => next());
  });

  // ---------------------------------------------------------------------------
  // Authentication & Registration Routes
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', async (req, res) => {
    try {
      const { hasAuthCookie } = extractAuthTokenCandidates(req);
      let authError: string | undefined;
      let user: UserProfile | null = null;

      const [state, settings] = await Promise.all([
        repository.getAdminAuthState(),
        repository.getCalendarSettings(),
      ]);

      try {
        user = await resolveAuthenticatedUser(req);
      } catch (err) {
        authError = (err as Error).message || 'Failed to verify session against user profiles.';
      }

      let hasFamilyAccess = false;
      if (user) {
        if (user.role === 'admin' || user.role === 'parent') {
          hasFamilyAccess = true;
        } else {
          hasFamilyAccess = await repository.hasActiveMemberAccess(settings.id, user.id);
        }
      }
      if (!hasFamilyAccess) {
        const fam = await resolveValidFamilySession(req, res, settings.id);
        hasFamilyAccess = fam.valid;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        authenticated: Boolean(user),
        hasAuthCookie,
        hasFamilyAccess,
        needsSetup: state.needsSetup,
        supabaseConfigured: state.supabaseConfigured,
        user,
        ...(authError ? { authError } : {}),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/session', async (req, res) => {
    try {
      const { accessToken, rememberMe } = (req.body || {}) as {
        accessToken?: string;
        rememberMe?: boolean;
      };
      const bearerHeader = req.headers.authorization;
      const bearerToken =
        bearerHeader && bearerHeader.startsWith('Bearer ')
          ? bearerHeader.slice(7).trim()
          : '';
      const candidateToken = (accessToken || bearerToken || '').trim();

      if (!candidateToken) {
        res.status(400).json({ error: 'Access token is required to establish session.' });
        return;
      }

      let user: UserProfile | null = null;
      const localPayload = verifyToken(candidateToken);
      if (localPayload && ['admin', 'parent', 'family_member'].includes(localPayload.role)) {
        user = await repository.getUserProfile(localPayload.sub);
      } else if (isSupabaseBackendConfigured()) {
        user = await repository.verifySupabaseUserToken(candidateToken);
      }

      if (!user) {
        res.status(401).json({ error: 'Session token could not be verified. Please sign in again.' });
        return;
      }

      const ttlSeconds = rememberMe === false ? 60 * 60 * 24 * 7 : 60 * 60 * 24 * 30;
      const sessionToken = signToken(
        {
          sub: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
        },
        ttlSeconds
      );
      res.cookie(AUTH_COOKIE_NAME, sessionToken, cookieOptions(req, ttlSeconds * 1000));
      res.json({ token: sessionToken, user });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    const limit = checkRateLimit(`setup:${getClientIp(req)}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes.' });
      return;
    }
    try {
      const { email, password, fullName } = req.body as {
        email?: string;
        password?: string;
        fullName?: string;
      };
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }
      const admin = await repository.claimInitialAdmin(email, password, fullName);
      const token = signToken({
        sub: admin.id,
        email: admin.email,
        fullName: admin.full_name,
        role: 'admin',
      });
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, 1000 * 60 * 60 * 24 * 7));
      res.status(201).json({ token, user: admin });
    } catch (err) {
      res.status(403).json({ error: (err as Error).message });
    }
  });

  // Public Registration: strictly creates 'family_member' role, never 'admin'
  app.post('/api/auth/signup', async (req, res) => {
    const limit = checkRateLimit(`signup:${getClientIp(req)}`, 15, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many sign-up attempts. Please try again later.' });
      return;
    }

    try {
      const { fullName, email, password, acceptedTerms, inviteToken } = req.body as {
        fullName?: string;
        email?: string;
        password?: string;
        acceptedTerms?: boolean;
        inviteToken?: string;
      };

      if (!fullName || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Please enter your full name.' });
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }
      if (!acceptedTerms) {
        res.status(400).json({ error: 'Please accept the terms and privacy policy to continue.' });
        return;
      }

      const result = await repository.registerFamilyAccount({
        fullName,
        email,
        password,
        inviteToken,
      });

      if (result.requiresEmailVerification) {
        res.status(201).json({
          user: result.user,
          requiresEmailVerification: true,
          linkedToCalendar: result.linkedToCalendar,
          token: null,
        });
        return;
      }

      const token = signToken({
        sub: result.user.id,
        email: result.user.email,
        fullName: result.user.full_name,
        role: 'family_member',
      });
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, 1000 * 60 * 60 * 24 * 7));
      res.status(201).json({
        token,
        user: result.user,
        requiresEmailVerification: false,
        linkedToCalendar: result.linkedToCalendar,
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const limit = checkRateLimit(`login:${getClientIp(req)}`, 20, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }

    try {
      const { email, password, rememberMe } = req.body as {
        email?: string;
        password?: string;
        rememberMe?: boolean;
      };
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const user = await repository.verifyUserLogin(email, password);
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const ttlSeconds = rememberMe ? 60 * 60 * 24 * 30 : 60 * 60 * 24 * 7;
      const token = signToken(
        {
          sub: user.id,
          email: user.email,
          fullName: user.full_name,
          role: user.role,
        },
        ttlSeconds
      );
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, ttlSeconds * 1000));
      res.json({ token, user });
    } catch (err) {
      res.status(401).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearCookieHelper(req, res, AUTH_COOKIE_NAME);
    res.json({ ok: true });
  });

  app.post('/api/auth/reset-password', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };
      if (!currentPassword || !newPassword || newPassword.length < 8) {
        res.status(400).json({ error: 'Provide current password and a new password (min 8 chars).' });
        return;
      }
      await repository.updateUserPassword(req.authUser!.id, currentPassword, newPassword);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Account Settings Routes (Any authenticated user)
  // ---------------------------------------------------------------------------
  app.get('/api/account', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const settings = await repository.getCalendarSettings();
      const hasMemberAccess =
        req.authUser!.role === 'admin' ||
        req.authUser!.role === 'parent' ||
        (await repository.hasActiveMemberAccess(settings.id, req.authUser!.id));
      res.json({
        user: req.authUser,
        hasCalendarAccess: hasMemberAccess,
        calendarTitle: settings.calendar_title,
        sessionInfo: {
          cookieProtected: true,
          csrfProtected: true,
          timezone: settings.timezone,
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/account', requireAuthenticated, async (req: AuthenticatedRequest, res) => {
    try {
      const { full_name, email } = req.body as { full_name?: string; email?: string };
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      const updated = await repository.updateUserProfile(req.authUser!.id, {
        full_name,
        email,
      });
      const token = signToken({
        sub: updated.id,
        email: updated.email,
        fullName: updated.full_name,
        role: updated.role,
      });
      res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, 1000 * 60 * 60 * 24 * 7));
      res.json({ user: updated, token });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Private Family Invitation & Access Gate Routes (Rate-limited)
  // ---------------------------------------------------------------------------
  app.get('/api/invite/:token', async (req, res) => {
    const limit = checkRateLimit(`invite-preview:${getClientIp(req)}`, 30, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many invitation checks. Please wait a moment.' });
      return;
    }

    try {
      const preview = await repository.previewInvitation(req.params.token || '');
      res.setHeader('Cache-Control', 'no-store');
      res.json(preview);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/invite/:token/accept', async (req, res) => {
    const limit = checkRateLimit(`invite-accept:${getClientIp(req)}`, 15, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many invitation attempts. Please wait a moment.' });
      return;
    }

    try {
      const authUser = await resolveAuthenticatedUser(req);
      const accepted = await repository.acceptInvitation(req.params.token || '', authUser);
      const familyToken = signToken(
        {
          sub: accepted.memberId,
          role: 'family_member',
          fullName: accepted.invitedName,
          calendarId: accepted.calendarId,
          invitationId: accepted.invitationId,
          memberId: accepted.memberId,
        },
        60 * 60 * 24 * 14
      );
      res.cookie(FAMILY_COOKIE_NAME, familyToken, cookieOptions(req, 1000 * 60 * 60 * 24 * 14));
      res.json({
        ok: true,
        token: familyToken,
        calendarId: accepted.calendarId,
        invitedName: accepted.invitedName,
      });
    } catch (err) {
      res.status(401).json({ error: (err as Error).message });
    }
  });

  app.post('/api/family/verify-invite', async (req, res) => {
    const limit = checkRateLimit(`invite-accept:${getClientIp(req)}`, 15, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many invitation attempts. Please wait a moment.' });
      return;
    }

    try {
      const { inviteToken } = req.body as { inviteToken?: string };
      if (!inviteToken) {
        res.status(400).json({ error: 'Invitation token is missing.' });
        return;
      }
      const authUser = await resolveAuthenticatedUser(req);
      const accepted = await repository.acceptInvitation(inviteToken, authUser);
      const familyToken = signToken(
        {
          sub: accepted.memberId,
          role: 'family_member',
          fullName: accepted.invitedName,
          calendarId: accepted.calendarId,
          invitationId: accepted.invitationId,
          memberId: accepted.memberId,
        },
        60 * 60 * 24 * 14
      );
      res.cookie(FAMILY_COOKIE_NAME, familyToken, cookieOptions(req, 1000 * 60 * 60 * 24 * 14));
      res.json({ token: familyToken, calendarId: accepted.calendarId });
    } catch (err) {
      res.status(401).json({ error: (err as Error).message });
    }
  });

  app.post('/api/family/unlock', async (req, res) => {
    const limit = checkRateLimit(`family-unlock:${getClientIp(req)}`, 20, 15 * 60 * 1000);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      res.status(429).json({ error: 'Too many passphrase attempts. Please wait a moment.' });
      return;
    }

    try {
      const { password } = req.body as { password?: string };
      if (!password) {
        res.status(400).json({ error: 'Please enter the family passphrase.' });
        return;
      }
      const result = await repository.verifyFamilyPassword(password);
      if (!result.valid) {
        res.status(401).json({ error: 'Incorrect family passphrase.' });
        return;
      }
      const familyToken = signToken(
        { sub: 'family-passphrase', role: 'family', calendarId: result.calendarId },
        60 * 60 * 24 * 14
      );
      res.cookie(FAMILY_COOKIE_NAME, familyToken, cookieOptions(req, 1000 * 60 * 60 * 24 * 14));
      res.json({ token: familyToken });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/family/leave', (req, res) => {
    clearCookieHelper(req, res, FAMILY_COOKIE_NAME);
    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // Private Calendar Data API (Strictly Authorized + Date-Enforced)
  // ---------------------------------------------------------------------------
  const handleCalendarRequest = async (req: Request, res: Response) => {
    try {
      const settings = await repository.getCalendarSettings();
      const serverToday = getTodayInTimezone(settings.timezone);

      // Cross-calendar tampering defense if ?calendarId=... is passed
      const requestedCalendarId =
        typeof req.query.calendarId === 'string' ? req.query.calendarId.trim() : '';
      if (requestedCalendarId && requestedCalendarId !== settings.id) {
        res.status(403).json({ error: 'Forbidden: you are not authorized to access this calendar.' });
        return;
      }

      const authUser = await resolveAuthenticatedUser(req);
      let hasAccess = false;
      let accessReason: string | undefined;

      if (authUser) {
        if (authUser.role === 'admin' || authUser.role === 'parent') {
          hasAccess = true;
        } else if (authUser.role === 'family_member') {
          hasAccess = await repository.hasActiveMemberAccess(settings.id, authUser.id);
        }
      }

      if (!hasAccess) {
        const famCheck = await resolveValidFamilySession(req, res, settings.id);
        hasAccess = famCheck.valid;
        if (!famCheck.valid && famCheck.reason) {
          accessReason = famCheck.reason;
        }
      }

      // Strict private access rule: calendar content MUST NOT be publicly accessible
      // without a valid invitation session, active family membership, or admin/parent session.
      const requiresAccess = !settings.public_calendar_enabled
        ? !(authUser?.role === 'admin' || authUser?.role === 'parent')
        : !hasAccess;

      const effectiveAccessMode =
        settings.access_mode === 'password' ? 'password' : 'invite';

      const baseCalendar = {
        id: settings.id,
        baby_name: settings.baby_name,
        calendar_title: settings.calendar_title,
        calendar_year: settings.calendar_year,
        start_date: settings.start_date,
        end_date: settings.end_date,
        timezone: settings.timezone,
        total_days: settings.total_days,
        hero_title: settings.hero_title,
        hero_subtitle: settings.hero_subtitle,
        countdown_visible: settings.countdown_visible,
        music_enabled: settings.music_enabled,
        snow_enabled: settings.snow_enabled,
      };

      res.setHeader('Cache-Control', 'no-store');

      if (requiresAccess) {
        const lockedPayload: PublicCalendarResponse = {
          requires_access: true,
          access_mode: effectiveAccessMode,
          public_calendar_enabled: settings.public_calendar_enabled,
          server_today: serverToday,
          timezone: settings.timezone,
          access_reason: accessReason,
          calendar: baseCalendar,
          days: [],
        };
        if (req.path === '/api/calendar') {
          res.status(401).json({
            ...lockedPayload,
            error: 'Private calendar access required. Please open your invitation link or sign in.',
          });
          return;
        }
        res.json(lockedPayload);
        return;
      }

      const allDays = await repository.getPublicDaysWithSignedUrls(settings);

      // NEVER expose photos, titles, captions, or messages for future or unpublished days
      const sanitizedDays: PublicCalendarDay[] = allDays.map((day) => {
        const unlocked = isDateUnlocked(day.scheduled_date, settings.timezone);
        const isToday = isTodayInTimezone(day.scheduled_date, settings.timezone);
        const isPublished = day.status === 'published' || (day.status === 'scheduled' && unlocked);
        const isAvailable = unlocked && isPublished;

        if (!isAvailable) {
          return {
            day_number: day.day_number,
            scheduled_date: day.scheduled_date,
            is_unlocked: unlocked,
            is_today: isToday,
            is_available: false,
            photo_url: null,
            thumbnail_url: null,
            image_width: null,
            image_height: null,
            is_animated: false,
            variants: null,
            photo_title: null,
            message: null,
            caption: null,
            published_at: null,
          };
        }

        return {
          day_number: day.day_number,
          scheduled_date: day.scheduled_date,
          is_unlocked: true,
          is_today: isToday,
          is_available: true,
          photo_url: day.photo_url,
          thumbnail_url: day.thumbnail_url,
          image_width: day.image_width ?? null,
          image_height: day.image_height ?? null,
          is_animated: Boolean(day.is_animated),
          variants: day.variants ?? null,
          photo_title: day.photo_title,
          message: day.message,
          caption: day.caption,
          published_at: day.published_at,
        };
      });

      const response: PublicCalendarResponse = {
        requires_access: false,
        access_mode: settings.access_mode,
        public_calendar_enabled: settings.public_calendar_enabled,
        server_today: serverToday,
        timezone: settings.timezone,
        calendar: baseCalendar,
        days: sanitizedDays,
      };

      res.json(response);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  };

  app.get('/api/public/calendar', handleCalendarRequest);
  app.get('/api/calendar', handleCalendarRequest);

  // ---------------------------------------------------------------------------
  // Signed Private Media Delivery Route (Local Persistent Mode)
  // ---------------------------------------------------------------------------
  app.get('/api/media/:dayId/:variant', async (req, res) => {
    try {
      const { dayId, variant } = req.params;
      const exp = String(req.query.exp || '');
      const scope = String(req.query.scope || '');
      const sig = String(req.query.sig || '');

      if (!/^[a-z0-9_.-]+$/i.test(variant)) {
        res.status(400).send('Invalid media variant');
        return;
      }
      if (scope !== 'public' && scope !== 'admin') {
        res.status(403).send('Forbidden');
        return;
      }

      const day = await repository.getAdminDayById(dayId);
      if (!day) {
        res.status(404).send('Not found');
        return;
      }

      let relPath: string | null = null;
      if (variant === 'thumb') {
        relPath = day.thumbnail_path;
      } else if (variant === 'full') {
        relPath = day.storage_path;
      } else if (variant === 'original' && scope === 'admin') {
        relPath = day.original_path || day.storage_path;
      } else if (variant.includes('.')) {
        const [tierKey, formatKey] = variant.split('.') as [ImageVariantTier, string];
        const entry = day.image_variants?.[tierKey];
        if (entry) {
          if (formatKey === 'avif') relPath = entry.avif || null;
          else if (formatKey === 'webp') relPath = entry.webp || null;
          else if (formatKey === 'fallback') relPath = entry.fallback || null;
        }
      }

      if (!relPath) {
        res.status(404).send('Image not found');
        return;
      }

      if (!verifyMediaSignature(day.id, variant, relPath, scope, exp, sig)) {
        res.status(403).send('Expired or invalid media signature');
        return;
      }

      if (scope === 'public') {
        const settings = await repository.getCalendarSettings();
        const unlocked = isDateUnlocked(day.scheduled_date, settings.timezone);
        const published = day.status === 'published' || (day.status === 'scheduled' && unlocked);
        if (!unlocked || !published) {
          res.status(403).send('This memory is not yet unlocked.');
          return;
        }
      }

      const absPath = resolveSafeUploadPath(relPath);
      if (!fs.existsSync(absPath)) {
        res.status(404).send('File missing on disk');
        return;
      }

      res.setHeader('Content-Type', getContentTypeFromPath(relPath));
      res.setHeader(
        'Cache-Control',
        scope === 'public' ? 'private, max-age=600' : 'private, no-store, max-age=0'
      );
      res.sendFile(absPath);
    } catch {
      res.status(403).send('Forbidden');
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Dashboard & Management API Routes (Strict RBAC)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireStudioRead, async (_req, res) => {
    try {
      const [stats, settings, days, recentActivity] = await Promise.all([
        repository.getDashboardStats(),
        repository.getCalendarSettings(),
        repository.getAdminDays(),
        repository.listRecentActivity(10),
      ]);
      res.json({
        stats,
        settings,
        days,
        recentActivity,
        serverToday: getTodayInTimezone(settings.timezone),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/days', requireStudioRead, async (_req, res) => {
    try {
      const days = await repository.getAdminDays();
      res.json({ days });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/admin/days/:dayNumber', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const { photo_title, message, caption, scheduled_date, status } = req.body as {
        photo_title?: string;
        message?: string;
        caption?: string;
        scheduled_date?: string;
        status?: DayStatus;
      };
      if (status && !['empty', 'draft', 'scheduled', 'published'].includes(status)) {
        res.status(400).json({ error: 'Invalid publication status' });
        return;
      }
      if (scheduled_date && !/^\d{4}-\d{2}-\d{2}$/.test(scheduled_date)) {
        res.status(400).json({ error: 'Invalid scheduled date format (expected YYYY-MM-DD)' });
        return;
      }
      const updated = await repository.updateDayContent(
        dayNumber,
        { photo_title, message, caption, scheduled_date, status },
        req.authUser!.id
      );
      res.json({ day: updated });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/days/:dayNumber/photo', requireAdminOnly, (req: AuthenticatedRequest, res) => {
    upload.single('photo')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({ error: uploadErr.message });
        return;
      }
      try {
        const dayNumber = Number(req.params.dayNumber);
        if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
          res.status(400).json({ error: 'Invalid day number' });
          return;
        }
        if (!req.file || !req.file.buffer) {
          res.status(400).json({ error: 'No image file provided' });
          return;
        }
        const body = req.body as {
          photo_title?: string;
          message?: string;
          caption?: string;
          status?: DayStatus;
          allowDuplicate?: string;
        };
        const result = await repository.uploadDayPhoto(
          dayNumber,
          req.file.buffer,
          {
            photo_title: body.photo_title,
            message: body.message,
            caption: body.caption,
            status: body.status,
            allowDuplicate: body.allowDuplicate === 'true',
          },
          req.authUser!.id
        );
        res.status(201).json(result);
      } catch (err) {
        const msg = (err as Error).message;
        if (msg.startsWith('DUPLICATE_PHOTO:')) {
          res.status(409).json({ error: msg.replace('DUPLICATE_PHOTO:', ''), code: 'DUPLICATE_PHOTO' });
          return;
        }
        res.status(400).json({ error: msg });
      }
    });
  });

  app.delete('/api/admin/days/:dayNumber/photo', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const day = await repository.deleteDayPhoto(dayNumber, req.authUser!.id);
      res.json({ day });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/days/:dayNumber', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const day = await repository.resetDayContent(dayNumber, req.authUser!.id);
      res.json({ day });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/settings', requireStudioRead, async (_req, res) => {
    try {
      const settings = await repository.getCalendarSettings();
      res.json({ settings });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/admin/settings', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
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
      };
      if (body.access_mode && !['public', 'password', 'invite'].includes(body.access_mode)) {
        res.status(400).json({ error: 'Invalid access mode' });
        return;
      }
      const settings = await repository.updateSettings(body, req.authUser!.id);
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Invitations & Family Members Routes
  // ---------------------------------------------------------------------------
  app.get('/api/admin/invitations', requireAdminOnly, async (_req, res) => {
    try {
      const invitations = await repository.listFamilyInvitations();
      res.json({ invitations });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invitations', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body as {
        invited_name?: string;
        invited_email?: string;
        expires_in_days?: number | null;
        max_uses?: number;
      };
      if (body.invited_email && body.invited_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.invited_email.trim())) {
        res.status(400).json({ error: 'Please provide a valid recipient email address.' });
        return;
      }
      const result = await repository.createFamilyInvitation({
        invited_name: body.invited_name,
        invited_email: body.invited_email,
        expires_in_days: body.expires_in_days,
        max_uses: body.max_uses,
        created_by: req.authUser!.id,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invitations/:id/resend', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await repository.resendFamilyInvitation(req.params.id, req.authUser!.id);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invitations/:id/revoke', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      await repository.revokeFamilyInvitation(req.params.id, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/invitations/:id', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      await repository.revokeFamilyInvitation(req.params.id, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Backward-compatible legacy alias routes
  app.get('/api/admin/invites', requireAdminOnly, async (_req, res) => {
    try {
      const invites = await repository.listFamilyInvitations();
      res.json({ invites });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invites', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const { label } = req.body as { label?: string };
      const result = await repository.createFamilyInvitation({
        invited_name: label || 'Family Invitation',
        created_by: req.authUser!.id,
      });
      res.status(201).json({ invite: result.invitation, rawToken: result.rawToken });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/invites/:id', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      await repository.revokeFamilyInvitation(req.params.id, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Family Members routes
  app.get('/api/admin/members', requireAdminOnly, async (_req, res) => {
    try {
      const members = await repository.listCalendarMembers();
      res.json({ members });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/members/:id/revoke', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      await repository.revokeMemberAccess(req.params.id, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/admin/members/:id/role', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      const { role } = req.body as { role?: 'parent' | 'family_member' };
      if (role !== 'parent' && role !== 'family_member') {
        res.status(400).json({ error: 'Role must be parent or family_member' });
        return;
      }
      await repository.updateMemberRole(req.params.id, role, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/members/:id', requireAdminOnly, async (req: AuthenticatedRequest, res) => {
    try {
      await repository.removeMember(req.params.id, req.authUser!.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}
