/** What is left to do after the user came back from Google or from a link in an email. */
import { create } from 'zustand';

export type AuthFollowUp =
  /** They are not signed in. The notice says why, and what helps. */
  | { type: 'sign-in'; notice: string }
  | { type: 'forgot-password'; notice: string }
  /** They are signed in through a reset link and need a password they know. */
  | { type: 'new-password' }
  /** They signed in once more for a change in the settings, and can go on there. */
  | { type: 'back-to-settings' };

interface AuthReturnState {
  followUp: AuthFollowUp | null;
}

export const useAuthReturnStore = create<AuthReturnState>()(() => ({ followUp: null }));

export function finishFollowUp(): void {
  useAuthReturnStore.setState({ followUp: null });
}
