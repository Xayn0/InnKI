/**
 * Decides which open canvas a key press or paste is meant for.
 *
 * With two documents side by side only the one used last responds. It keeps responding when
 * nothing has focus, e.g. after a click on an "accept" button that then disappeared, but never
 * while the user is in a text field, a menu or another part of the app.
 */

/** Mounted canvases, most recently used last. */
let canvases: HTMLElement[] = [];

/** Marks a canvas as the one in use. Call on mount and whenever the user touches it. */
export function claimKeyboard(root: HTMLElement): void {
  canvases = [...canvases.filter((canvas) => canvas !== root), root];
}

export function releaseKeyboard(root: HTMLElement): void {
  canvases = canvases.filter((canvas) => canvas !== root);
}

export function receivesKeyboard(root: HTMLElement, target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || isTextField(target)) return false;
  return root.contains(target) || (target === document.body && canvases.at(-1) === root);
}

function isTextField(target: HTMLElement): boolean {
  return target.isContentEditable || target.closest('input, textarea, select') !== null;
}
