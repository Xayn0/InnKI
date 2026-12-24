/** True on macOS, iOS and iPadOS, where Command takes the place of Ctrl in shortcuts. */
export function isApplePlatform(): boolean {
  return /Mac|iPad|iPhone/.test(navigator.platform);
}

/** True on iOS and iPadOS. An iPad calls itself a Mac, but no Mac has a touchscreen. */
export function isIos(): boolean {
  return isApplePlatform() && navigator.maxTouchPoints > 1;
}
