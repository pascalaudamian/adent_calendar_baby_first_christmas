import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let runtimeUrl =
  (import.meta.env.NEXT_PUBLIC_ADVENT_SUPABASE_URL as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  '';

let runtimeAnonKey =
  (import.meta.env.NEXT_PUBLIC_ADVENT_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  '';

let clientInstance: SupabaseClient | null = null;
let initPromise: Promise<void> | null = null;

export function isSupabaseClientConfigured(): boolean {
  return Boolean(runtimeUrl && runtimeAnonKey);
}

export async function initSupabaseClient(): Promise<void> {
  if (isSupabaseClientConfigured()) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const res = await fetch('/api/config/public');
      if (!res.ok) return;
      const data = (await res.json()) as {
        supabaseUrl?: string;
        supabaseAnonKey?: string;
      };
      if (data.supabaseUrl && data.supabaseAnonKey) {
        runtimeUrl = data.supabaseUrl;
        runtimeAnonKey = data.supabaseAnonKey;
      }
    } catch {
      // ignore runtime config fetch errors
    }
  })();

  return initPromise;
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!runtimeUrl || !runtimeAnonKey) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = createClient(runtimeUrl, runtimeAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return clientInstance;
}
