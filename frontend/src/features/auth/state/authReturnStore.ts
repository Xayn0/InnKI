import { create } from 'zustand';

export type AuthFollowUp =
  | { type: 'sign-in'; notice: string }
  | { type: 'forgot-password'; notice: string }
  | { type: 'new-password' }
  | { type: 'back-to-settings' };

interface AuthReturnState {
  followUp: AuthFollowUp | null;
}

export const useAuthReturnStore = create<AuthReturnState>()(() => ({ followUp: null }));

export function finishFollowUp(): void {
  useAuthReturnStore.setState({ followUp: null });
}
