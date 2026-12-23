/** Public API of the auth feature: signing in with Google or email. See ARCHITECTURE.md §3.8. */
export type { AuthApi, AuthStatus, AuthUser } from './model/types';
export { AuthDialog } from './components/AuthDialog';
export { AuthReturnDialog } from './components/AuthReturnDialog';
export { ImportOffer } from './components/ImportOffer';
export { SetPasswordDialog } from './components/SetPasswordDialog';
export { SignInAgain } from './components/SignInAgain';
export { AuthFailure, failureMessage } from './lib/authFailure';
export { completeAuthReturn } from './lib/completeAuthReturn';
export { getAccessToken } from './lib/getAccessToken';
/** For features that read rows of their own. Row-level security limits it to the signed-in user. */
export { supabase } from './lib/supabaseClient';
export { finishFollowUp, useAuthReturnStore } from './state/authReturnStore';
export { useAuth } from './useAuth';
