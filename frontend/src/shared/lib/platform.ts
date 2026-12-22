/** True on macOS, iOS and iPadOS, where Command takes the place of Ctrl in shortcuts. */
export function isApplePlatform(): boolean {
  return /Mac|iPad|iPhone/.test(navigator.platform);
}
