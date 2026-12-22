/** Toasts float above dialogs and popovers, so tapping one must not count as an outside click. */
export function keepOpenForToasts(event: Event) {
  if (event.target instanceof Element && event.target.closest('[data-toaster]')) {
    event.preventDefault();
  }
}
