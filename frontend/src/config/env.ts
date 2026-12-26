declare const __APP_VERSION__: string;

function optional(name: string): string | undefined {
  const value = (import.meta.env as Record<string, string | undefined>)[name];
  return value && value.trim() !== '' ? value.trim() : undefined;
}

export const env = {
  appVersion: __APP_VERSION__,

  apiBaseUrl: (optional('VITE_API_BASE_URL') ?? 'http://localhost:8000').replace(/\/$/, ''),

  supabaseUrl: optional('VITE_SUPABASE_URL'),

  supabaseAnonKey: optional('VITE_SUPABASE_ANON_KEY'),
} as const;
