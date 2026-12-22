/** Public API of the auth feature (Supabase email/password). See ARCHITECTURE.md §3.5. */
export type { AuthApi, AuthStatus, AuthUser } from './model/types';
export { AuthDialog } from './components/AuthDialog';
export { ImportOffer } from './components/ImportOffer';
export { getAccessToken } from './lib/getAccessToken';
export { useAuth } from './useAuth';
