import type {
  AccessMode,
  AuthStatusResponse,
  CalendarDayAdmin,
  CalendarSettings,
  DashboardStats,
  DayStatus,
  InvitationLinkRecord,
  PublicCalendarResponse,
} from '../types/calendar';

let adminTokenInMemory: string | null = null;
let familyTokenInMemory: string | null = null;

export function setAdminToken(token: string | null): void {
  adminTokenInMemory = token;
}

export function getAdminToken(): string | null {
  return adminTokenInMemory;
}

export function setFamilyToken(token: string | null): void {
  familyTokenInMemory = token;
}

export function getFamilyToken(): string | null {
  return familyTokenInMemory;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (adminTokenInMemory) {
    headers.set('Authorization', `Bearer ${adminTokenInMemory}`);
  }
  if (familyTokenInMemory) {
    headers.set('X-Family-Token', familyTokenInMemory);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data;
}

// -----------------------------------------------------------------------------
// Public & Family Access APIs
// -----------------------------------------------------------------------------
export function fetchPublicCalendar(): Promise<PublicCalendarResponse> {
  return apiFetch<PublicCalendarResponse>('/api/public/calendar');
}

export async function unlockWithFamilyPassword(password: string): Promise<string> {
  const res = await apiFetch<{ token: string }>('/api/family/unlock', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  setFamilyToken(res.token);
  return res.token;
}

export async function verifyFamilyInvite(inviteToken: string): Promise<string> {
  const res = await apiFetch<{ token: string }>('/api/family/verify-invite', {
    method: 'POST',
    body: JSON.stringify({ inviteToken }),
  });
  setFamilyToken(res.token);
  return res.token;
}

// -----------------------------------------------------------------------------
// Authentication APIs
// -----------------------------------------------------------------------------
export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiFetch<AuthStatusResponse>('/api/auth/status');
}

export async function setupInitialAdmin(
  email: string,
  password: string
): Promise<{ token: string; user: { id: string; email: string; role: string } }> {
  const res = await apiFetch<{ token: string; user: { id: string; email: string; role: string } }>(
    '/api/auth/setup',
    {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }
  );
  setAdminToken(res.token);
  return res;
}

export async function loginAdmin(
  email: string,
  password: string
): Promise<{ token: string; user: { id: string; email: string; role: string } }> {
  const res = await apiFetch<{ token: string; user: { id: string; email: string; role: string } }>(
    '/api/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }
  );
  setAdminToken(res.token);
  return res;
}

export async function logoutAdmin(): Promise<void> {
  try {
    await apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  } finally {
    setAdminToken(null);
  }
}

export function resetAdminPassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

// -----------------------------------------------------------------------------
// Admin Management APIs
// -----------------------------------------------------------------------------
export function fetchAdminOverview(): Promise<{
  stats: DashboardStats;
  settings: CalendarSettings;
  days: CalendarDayAdmin[];
  serverToday: string;
}> {
  return apiFetch('/api/admin/overview');
}

export function updateAdminDay(
  dayNumber: number,
  payload: {
    photo_title?: string;
    message?: string;
    caption?: string;
    scheduled_date?: string;
    status?: DayStatus;
  }
): Promise<{ day: CalendarDayAdmin }> {
  return apiFetch(`/api/admin/days/${dayNumber}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteAdminDayPhoto(dayNumber: number): Promise<{ day: CalendarDayAdmin }> {
  return apiFetch(`/api/admin/days/${dayNumber}/photo`, {
    method: 'DELETE',
  });
}

export function resetAdminDay(dayNumber: number): Promise<{ day: CalendarDayAdmin }> {
  return apiFetch(`/api/admin/days/${dayNumber}`, {
    method: 'DELETE',
  });
}

export function uploadAdminDayPhoto(
  dayNumber: number,
  file: File,
  metadata: {
    photo_title?: string;
    message?: string;
    caption?: string;
    status?: DayStatus;
    allowDuplicate?: boolean;
  },
  onProgress?: (percent: number) => void
): Promise<{ day: CalendarDayAdmin; duplicateOfDay: number | null }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('photo', file);
    if (metadata.photo_title !== undefined) formData.append('photo_title', metadata.photo_title);
    if (metadata.message !== undefined) formData.append('message', metadata.message);
    if (metadata.caption !== undefined) formData.append('caption', metadata.caption);
    if (metadata.status !== undefined) formData.append('status', metadata.status);
    if (metadata.allowDuplicate) formData.append('allowDuplicate', 'true');

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/admin/days/${dayNumber}/photo`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (adminTokenInMemory) {
      xhr.setRequestHeader('Authorization', `Bearer ${adminTokenInMemory}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve(parsed);
        } else {
          const err = new Error(parsed.error || 'Upload failed') as Error & {
            status?: number;
            code?: string;
          };
          err.status = xhr.status;
          err.code = parsed.code;
          reject(err);
        }
      } catch {
        reject(new Error('Unexpected server response during upload'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during photo upload'));
    xhr.send(formData);
  });
}

export function updateAdminSettings(payload: {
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
}): Promise<{ settings: CalendarSettings }> {
  return apiFetch('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function fetchInvites(): Promise<{ invites: InvitationLinkRecord[] }> {
  return apiFetch('/api/admin/invites');
}

export function createInvite(label: string): Promise<{ invite: InvitationLinkRecord; rawToken: string }> {
  return apiFetch('/api/admin/invites', {
    method: 'POST',
    body: JSON.stringify({ label }),
  });
}

export function revokeInvite(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/admin/invites/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
