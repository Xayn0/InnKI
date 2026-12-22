/**
 * Toast state and the `toast` functions that feed it. Plain functions, so stores and
 * services can report outcomes without a React hook. `Toaster` renders the list.
 */
import { nanoid } from 'nanoid';
import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastOptions {
  description?: string;
  action?: { label: string; onClick: () => void };
  /** Reuse an id to replace a toast instead of stacking repeats (e.g. autosave errors). */
  id?: string;
  /** Milliseconds on screen. Pass Infinity to keep it until dismissed. */
  duration?: number;
}

export interface Toast extends ToastOptions {
  id: string;
  /** Unique per call, so a toast replaced under the same id starts a fresh countdown. */
  key: string;
  tone: ToastTone;
  message: string;
  duration: number;
  /** True while the exit transition plays. */
  closing: boolean;
}

const MAX_TOASTS = 3;
const BRIEF_MS = 4000;
/** For toasts the user has to read closely or act on. */
const LONG_MS = 8000;
/** Matches the exit transition in ToastItem. */
const EXIT_MS = 150;

interface ToastState {
  toasts: Toast[];
}

export const useToastStore = create<ToastState>(() => ({ toasts: [] }));

function show(tone: ToastTone, message: string, options: ToastOptions = {}): string {
  const key = nanoid();
  const id = options.id ?? key;
  const needsTime = tone === 'error' || options.action !== undefined;
  const toast: Toast = {
    ...options,
    id,
    key,
    tone,
    message,
    duration: options.duration ?? (needsTime ? LONG_MS : BRIEF_MS),
    closing: false,
  };
  useToastStore.setState(({ toasts }) => {
    const exists = toasts.some((t) => t.id === id);
    const next = exists ? toasts.map((t) => (t.id === id ? toast : t)) : [...toasts, toast];
    return { toasts: next.slice(-MAX_TOASTS) };
  });
  return id;
}

function dismiss(id: string): void {
  useToastStore.setState(({ toasts }) => ({
    toasts: toasts.map((t) => (t.id === id ? { ...t, closing: true } : t)),
  }));
  // A toast shown again under the same id in the meantime is no longer closing, so it stays.
  setTimeout(() => {
    useToastStore.setState(({ toasts }) => ({
      toasts: toasts.filter((t) => t.id !== id || !t.closing),
    }));
  }, EXIT_MS);
}

/** Each show function returns the toast's id, which `toast.dismiss` accepts. */
export const toast = {
  success: (message: string, options?: ToastOptions) => show('success', message, options),
  error: (message: string, options?: ToastOptions) => show('error', message, options),
  info: (message: string, options?: ToastOptions) => show('info', message, options),
  dismiss,
};
