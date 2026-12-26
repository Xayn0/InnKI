import { useStore } from 'zustand';
import type { AuthApi } from './model/types';
import { authStore } from './state/authStore';

export function useAuth(): AuthApi {
  return useStore(authStore);
}
