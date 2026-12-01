export type DayStatus = 'empty' | 'draft' | 'scheduled' | 'published';

export type AccessMode = 'public' | 'password' | 'invite';

export interface CalendarSettings {
  id: string;
  baby_name: string;
  calendar_title: string;
  calendar_year: number;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  timezone: string; // Default: Europe/Bucharest
  total_days: number;
  hero_title: string;
  hero_subtitle: string;
  countdown_visible: boolean;
  music_enabled: boolean;
  snow_enabled: boolean;
  public_calendar_enabled: boolean;
  access_mode: AccessMode;
  has_family_password?: boolean;
  is_active: boolean;
  updated_at: string;
}

export interface CalendarDayAdmin {
  id: string;
  calendar_id: string;
  day_number: number;
  scheduled_date: string; // YYYY-MM-DD
  storage_path: string | null;
  thumbnail_path: string | null;
  file_hash: string | null;
  photo_url: string | null;
  thumbnail_url: string | null;
  photo_title: string;
  message: string;
  caption: string;
  status: DayStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicCalendarDay {
  day_number: number;
  scheduled_date: string;
  is_unlocked: boolean;
  is_today: boolean;
  is_available: boolean; // unlocked AND published with content
  photo_url: string | null;
  thumbnail_url: string | null;
  photo_title: string | null;
  message: string | null;
  caption: string | null;
  published_at: string | null;
}

export interface PublicCalendarResponse {
  requires_access: boolean;
  access_mode: AccessMode;
  public_calendar_enabled: boolean;
  server_today: string;
  timezone: string;
  calendar: {
    baby_name: string;
    calendar_title: string;
    calendar_year: number;
    start_date: string;
    end_date: string;
    timezone: string;
    total_days: number;
    hero_title: string;
    hero_subtitle: string;
    countdown_visible: boolean;
    music_enabled: boolean;
    snow_enabled: boolean;
  };
  days: PublicCalendarDay[];
}

export interface DashboardStats {
  totalDays: number;
  uploadedPhotos: number;
  publishedDays: number;
  scheduledDays: number;
  draftDays: number;
  emptyDays: number;
  completionPercent: number;
  storageBackend: 'supabase' | 'local';
}

export interface InvitationLinkRecord {
  id: string;
  label: string;
  token_prefix: string;
  revoked: boolean;
  created_at: string;
  last_used_at: string | null;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  needsSetup: boolean;
  supabaseConfigured: boolean;
  user: {
    id: string;
    email: string;
    role: string;
  } | null;
}
