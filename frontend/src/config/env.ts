/**
 * Typed access to build-time configuration (Vite `VITE_*` variables, see .env.example).
 * Everything here is public: it ships in the bundle. Never put secrets in VITE_* variables.
 */

function optional(name: string): string | undefined {
  const value = (import.meta.env as Record<string, string | undefined>)[name];
  return value && value.trim() !== '' ? value.trim() : undefined;
}

export const env = {
  /** Base URL of the FastAPI agent backend, without a trailing slash. */
  apiBaseUrl: (optional('VITE_API_BASE_URL') ?? 'http://localhost:8000').replace(/\/$/, ''),
  /** Supabase project URL. When missing, the app runs in local-only (guest) mode. */
  supabaseUrl: optional('VITE_SUPABASE_URL'),
  /** Supabase publishable (anon) key. Safe to expose; row-level security protects the data. */
  supabaseAnonKey: optional('VITE_SUPABASE_ANON_KEY'),
} as const;

export const isCloudConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);
