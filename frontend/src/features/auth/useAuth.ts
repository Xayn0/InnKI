import { useStore } from 'zustand';
import type { AuthApi } from './model/types';
import { authStore } from './state/authStore';

/** The signed-in user and the sign-in, sign-up and sign-out actions. */
export function useAuth(): AuthApi {
  return useStore(authStore);
}
