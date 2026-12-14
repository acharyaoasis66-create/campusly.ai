import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
);

export const MEDIA_BUCKET = 'campusly-media';

export const MISSING_CONFIG_MESSAGE =
  'Supabase environment variables are missing on this deployment. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your hosting settings (e.g. Vercel → Settings → Environment Variables) and redeploy.';

export function assertSupabaseConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error(MISSING_CONFIG_MESSAGE);
  }
}

export function formatSupabaseError(error: unknown, fallback = 'Operation failed.'): string {
  if (!isSupabaseConfigured) {
    return MISSING_CONFIG_MESSAGE;
  }
  if (!error) return fallback;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const msg = String((error as { message: unknown }).message || fallback);
    if (msg.toLowerCase().includes('failed to fetch')) {
      return 'Unable to reach Supabase. Check that VITE_SUPABASE_URL is valid (starts with https://), your Supabase project is active, and redeploy.';
    }
    if (msg.includes('relation') && msg.includes('does not exist')) {
      return 'Database tables are not set up yet. Run supabase/schema.sql in your Supabase SQL Editor.';
    }
    return msg;
  }
  return error instanceof Error ? error.message : fallback;
}
