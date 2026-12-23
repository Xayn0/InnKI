/** True on macOS, iOS and iPadOS, where Command takes the place of Ctrl in shortcuts. */
export function isApplePlatform(): boolean {
  return /Mac|iPad|iPhone/.test(navigator.platform);
}

/** Only for differences in how browsers draw. Android reports itself as Linux, never as Windows. */
export const isWindows = navigator.userAgent.includes('Windows NT');
