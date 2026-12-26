let canvases: HTMLElement[] = [];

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
