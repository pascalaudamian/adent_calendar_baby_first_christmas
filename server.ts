import dotenv from 'dotenv';

dotenv.config({ path: ['.env.development.local', '.env'] });
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type { AccessMode, DayStatus, PublicCalendarDay, PublicCalendarResponse } from './src/types/calendar.ts';
import { signToken, verifyMediaSignature, verifyToken, type TokenPayload } from './server/security.ts';
import { ensureSupabaseSchemaMigrated } from './server/migrate.ts';
import { isSupabaseBackendConfigured, repository, resolveSafeUploadPath } from './server/store.ts';
import { getTodayInTimezone, isDateUnlocked, isTodayInTimezone } from './server/timezone.ts';

interface AuthenticatedRequest extends Request {
  authUser?: TokenPayload;
}

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Unsupported file format. Please upload JPG, PNG, or WEBP images.'));
      return;
    }
    cb(null, true);
  },
});

const ADMIN_COOKIE_NAME = 'lm_admin_session';

function extractAdminToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  if (cookies && cookies[ADMIN_COOKIE_NAME]) {
    return cookies[ADMIN_COOKIE_NAME];
  }
  return null;
}

function setAdminSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    maxAge: 1000 * 60 * 60 * 24 * 7,
    path: '/',
  });
}

async function resolveAdminSession(req: Request): Promise<TokenPayload | null> {
  const token = extractAdminToken(req);
  if (!token) return null;

  // Check local HMAC session token first
  const localPayload = verifyToken(token);
  if (localPayload && localPayload.role === 'admin') {
    return localPayload;
  }

  // If Supabase backend is active, verify Supabase Auth JWT
  if (isSupabaseBackendConfigured()) {
    const sbUser = await repository.verifySupabaseAdminToken(token);
    if (sbUser) {
      return {
        sub: sbUser.id,
        email: sbUser.email,
        role: 'admin',
        exp: Math.floor(Date.now() / 1000) + 3600,
      };
    }
  }
  return null;
}

async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const admin = await resolveAdminSession(req);
    if (!admin) {
      res.status(401).json({ error: 'Unauthorized. Please sign in as administrator.' });
      return;
    }
    req.authUser = admin;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication verification failed.' });
  }
}

async function startServer(): Promise<void> {
  await ensureSupabaseSchemaMigrated();
  const app = express();
  app.set('trust proxy', 1);

  // Prevent search engine indexing across the private family app & media routes
  app.use((_req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // CSRF defense on mutating API routes when cookie auth may be present
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
      const originMatchesHost = origin ? origin.includes(host) : false;
      if (!hasCustomHeader && !originMatchesHost) {
        res.status(403).json({ error: 'Forbidden: missing request verification header.' });
        return;
      }
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // Health Check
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

  // ---------------------------------------------------------------------------
  // Auth Routes
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', async (req, res) => {
    try {
      const state = await repository.getAdminAuthState();
      const session = await resolveAdminSession(req);
      res.json({
        authenticated: Boolean(session),
        needsSetup: state.needsSetup,
        supabaseConfigured: state.supabaseConfigured,
        user: session
          ? { id: session.sub, email: session.email || '', role: session.role }
          : null,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }
      const admin = await repository.claimInitialAdmin(email, password);
      const token = signToken({ sub: admin.id, email: admin.email, role: 'admin' });
      setAdminSessionCookie(req, res, token);
      res.status(201).json({ token, user: admin });
    } catch (err) {
      res.status(403).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      const admin = await repository.verifyAdminLogin(email, password);
      if (!admin) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const token = signToken({ sub: admin.id, email: admin.email, role: 'admin' });
      setAdminSessionCookie(req, res, token);
      res.json({ token, user: admin });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.clearCookie(ADMIN_COOKIE_NAME, {
      httpOnly: true,
      secure: isHttps,
      sameSite: isHttps ? 'none' : 'lax',
      partitioned: isHttps,
      path: '/',
    });
    res.json({ ok: true });
  });

  app.post('/api/auth/reset-password', requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };
      if (!currentPassword || !newPassword || newPassword.length < 8) {
        res.status(400).json({ error: 'Provide current password and a new password (min 8 chars).' });
        return;
      }
      await repository.updateAdminPassword(req.authUser!.sub, currentPassword, newPassword);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Family Access Gate Routes
  // ---------------------------------------------------------------------------
  app.post('/api/family/unlock', async (req, res) => {
    try {
      const { password } = req.body as { password?: string };
      if (!password) {
        res.status(400).json({ error: 'Please enter the family passphrase.' });
        return;
      }
      const valid = await repository.verifyFamilyPassword(password);
      if (!valid) {
        res.status(401).json({ error: 'Incorrect family passphrase.' });
        return;
      }
      const familyToken = signToken({ sub: 'family-guest', role: 'family' }, 60 * 60 * 24 * 14);
      res.json({ token: familyToken });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/family/verify-invite', async (req, res) => {
    try {
      const { inviteToken } = req.body as { inviteToken?: string };
      if (!inviteToken) {
        res.status(400).json({ error: 'Invitation token is missing.' });
        return;
      }
      const valid = await repository.verifyInviteToken(inviteToken);
      if (!valid) {
        res.status(401).json({ error: 'This invitation link is invalid or has been revoked.' });
        return;
      }
      const familyToken = signToken({ sub: 'family-invite', role: 'family' }, 60 * 60 * 24 * 14);
      res.json({ token: familyToken });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Public Advent Calendar API (STRICTLY ENFORCES DATE & ACCESS CONTROL)
  // ---------------------------------------------------------------------------
  app.get('/api/public/calendar', async (req, res) => {
    try {
      const settings = await repository.getCalendarSettings();
      const serverToday = getTodayInTimezone(settings.timezone);

      // Check if admin or family guest is authenticated
      const adminSession = await resolveAdminSession(req);
      const familyHeader = req.headers['x-family-token'];
      const familySession =
        typeof familyHeader === 'string' ? verifyToken(familyHeader) : null;
      const hasFamilyAccess =
        Boolean(adminSession) || Boolean(familySession && familySession.role === 'family');

      // Check calendar visibility & family access mode
      const requiresAccess =
        !settings.public_calendar_enabled
          ? !adminSession
          : settings.access_mode !== 'public' && !hasFamilyAccess;

      const baseCalendar = {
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

      if (requiresAccess) {
        const lockedPayload: PublicCalendarResponse = {
          requires_access: true,
          access_mode: settings.access_mode,
          public_calendar_enabled: settings.public_calendar_enabled,
          server_today: serverToday,
          timezone: settings.timezone,
          calendar: baseCalendar,
          days: [],
        };
        res.json(lockedPayload);
        return;
      }

      const allDays = await repository.getPublicDaysWithSignedUrls(settings);

      // NEVER return photo URLs, messages, titles, or captions for future or unpublished days!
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

      res.setHeader('Cache-Control', 'no-store');
      res.json(response);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Signed Private Media Delivery Route (Local Persistent Mode)
  // ---------------------------------------------------------------------------
  app.get('/api/media/:dayId/:variant', async (req, res) => {
    try {
      const { dayId, variant } = req.params;
      const exp = String(req.query.exp || '');
      const scope = String(req.query.scope || '');
      const sig = String(req.query.sig || '');

      if (variant !== 'full' && variant !== 'thumb') {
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

      const relPath = variant === 'thumb' ? day.thumbnail_path : day.storage_path;
      if (!relPath) {
        res.status(404).send('Image not found');
        return;
      }

      if (!verifyMediaSignature(day.id, variant, relPath, scope, exp, sig)) {
        res.status(403).send('Expired or invalid media signature');
        return;
      }

      // Double-enforce date & publication restrictions on public media requests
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

      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.sendFile(absPath);
    } catch {
      res.status(403).send('Forbidden');
    }
  });

  // ---------------------------------------------------------------------------
  // Admin API Routes (Protected by requireAdmin)
  // ---------------------------------------------------------------------------
  app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
    try {
      const [stats, settings, days] = await Promise.all([
        repository.getDashboardStats(),
        repository.getCalendarSettings(),
        repository.getAdminDays(),
      ]);
      res.json({
        stats,
        settings,
        days,
        serverToday: getTodayInTimezone(settings.timezone),
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/days', requireAdmin, async (_req, res) => {
    try {
      const days = await repository.getAdminDays();
      res.json({ days });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/admin/days/:dayNumber', requireAdmin, async (req, res) => {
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
      const updated = await repository.updateDayContent(dayNumber, {
        photo_title,
        message,
        caption,
        scheduled_date,
        status,
      });
      res.json({ day: updated });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/days/:dayNumber/photo', requireAdmin, (req, res) => {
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
        const result = await repository.uploadDayPhoto(dayNumber, req.file.buffer, {
          photo_title: body.photo_title,
          message: body.message,
          caption: body.caption,
          status: body.status,
          allowDuplicate: body.allowDuplicate === 'true',
        });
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

  app.delete('/api/admin/days/:dayNumber/photo', requireAdmin, async (req, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const day = await repository.deleteDayPhoto(dayNumber);
      res.json({ day });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/days/:dayNumber', requireAdmin, async (req, res) => {
    try {
      const dayNumber = Number(req.params.dayNumber);
      if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 31) {
        res.status(400).json({ error: 'Invalid day number' });
        return;
      }
      const day = await repository.resetDayContent(dayNumber);
      res.json({ day });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/settings', requireAdmin, async (_req, res) => {
    try {
      const settings = await repository.getCalendarSettings();
      res.json({ settings });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.put('/api/admin/settings', requireAdmin, async (req, res) => {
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
      const settings = await repository.updateSettings(body);
      res.json({ settings });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/admin/invites', requireAdmin, async (_req, res) => {
    try {
      const invites = await repository.listInvites();
      res.json({ invites });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/admin/invites', requireAdmin, async (req, res) => {
    try {
      const { label } = req.body as { label?: string };
      const result = await repository.createInvite(label || 'Family Invitation');
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/admin/invites/:id', requireAdmin, async (req, res) => {
    try {
      await repository.revokeInvite(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---------------------------------------------------------------------------
  // Frontend Serving (Vite dev middleware in dev, static dist/ in production)
  // ---------------------------------------------------------------------------
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`24 Little Moments server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
