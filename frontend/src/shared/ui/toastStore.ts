import { nanoid } from 'nanoid';
import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastOptions {
  description?: string;
  action?: { label: string; onClick: () => void };

  id?: string;

  duration?: number;
}

export interface Toast extends ToastOptions {
  id: string;

  key: string;
  tone: ToastTone;
  message: string;
  duration: number;

  closing: boolean;
}

const MAX_TOASTS = 3;
const BRIEF_MS = 4000;

const LONG_MS = 8000;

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

  setTimeout(() => {
    useToastStore.setState(({ toasts }) => ({
      toasts: toasts.filter((t) => t.id !== id || !t.closing),
    }));
  }, EXIT_MS);
}

export const toast = {
  success: (message: string, options?: ToastOptions) => show('success', message, options),
  error: (message: string, options?: ToastOptions) => show('error', message, options),
  info: (message: string, options?: ToastOptions) => show('info', message, options),
  dismiss,
};
