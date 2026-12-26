export function isApplePlatform(): boolean {
  return /Mac|iPad|iPhone/.test(navigator.platform);
}

export function isIos(): boolean {
  return isApplePlatform() && navigator.maxTouchPoints > 1;
}
