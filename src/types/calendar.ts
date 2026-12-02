export type DayStatus = 'empty' | 'draft' | 'scheduled' | 'published';

export type AccessMode = 'public' | 'password' | 'invite';

export type UserRole = 'admin' | 'parent' | 'family_member';

export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';

export type MemberAccessStatus = 'pending' | 'active' | 'revoked' | 'expired';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  created_at?: string;
}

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

export type ImageVariantTier =
  | 'thumb_320'
  | 'small_640'
  | 'mobile_1080'
  | 'tablet_1440'
  | 'desktop_1920';

export interface StoredImageVariantPaths {
  width: number;
  height: number;
  avif?: string;
  webp?: string;
  fallback: string;
  fallback_mime?: string;
}

export type StoredImageVariantsMap = Partial<Record<ImageVariantTier, StoredImageVariantPaths>>;

export interface SignedImageVariantUrls {
  width: number;
  height: number;
  avif_url?: string | null;
  webp_url?: string | null;
  fallback_url: string;
  fallback_mime?: string;
}

export type SignedImageVariantsMap = Partial<Record<ImageVariantTier, SignedImageVariantUrls>>;

export interface CalendarDayAdmin {
  id: string;
  calendar_id: string;
  day_number: number;
  scheduled_date: string; // YYYY-MM-DD
  storage_path: string | null;
  thumbnail_path: string | null;
  original_path?: string | null;
  original_mime?: string | null;
  image_width?: number | null;
  image_height?: number | null;
  is_animated?: boolean;
  image_variants?: StoredImageVariantsMap | null;
  file_hash: string | null;
  photo_url: string | null;
  thumbnail_url: string | null;
  variants?: SignedImageVariantsMap | null;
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
  image_width?: number | null;
  image_height?: number | null;
  is_animated?: boolean;
  variants?: SignedImageVariantsMap | null;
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
  access_reason?: string;
  calendar: {
    id?: string;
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
  invitedMembersCount: number;
  acceptedInvitationsCount: number;
  activeMembersCount: number;
  storageBackend: 'supabase' | 'local';
}

export interface FamilyInvitationRecord {
  id: string;
  calendar_id?: string;
  invited_name: string;
  invited_email: string;
  token_prefix: string;
  status: InvitationStatus;
  expires_at: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  max_uses: number;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
}

export interface InvitationPreviewResponse {
  valid: boolean;
  reason: 'valid' | 'invalid' | 'expired' | 'revoked' | 'exhausted';
  invited_name: string;
  calendar_title: string;
  baby_name: string;
  calendar_year: number;
  expires_at: string | null;
}

export interface CalendarMemberRecord {
  id: string;
  calendar_id: string;
  user_id: string | null;
  invitation_id: string | null;
  member_name: string;
  member_email: string;
  role: UserRole;
  access_status: MemberAccessStatus;
  last_access_at: string | null;
  revoked_at: string | null;
  created_at: string;
  invitation_prefix?: string | null;
  invitation_status?: InvitationStatus | null;
}

export interface ActivityLogRecord {
  id: string;
  user_id: string | null;
  calendar_id: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  hasAuthCookie?: boolean;
  hasFamilyAccess: boolean;
  needsSetup: boolean;
  supabaseConfigured: boolean;
  user: UserProfile | null;
  authError?: string;
}
