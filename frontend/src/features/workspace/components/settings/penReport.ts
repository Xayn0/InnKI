export interface PenSample {
  pointerType: string;
  pressure: number;
  buttons: number;
  timeStamp?: number;
}

export interface PenReport {
  device: 'pen' | 'touch' | 'mouse';

  pressure: number;

  hasRealPressure: boolean;

  firstPressure: number | null;
  isSideButtonHeld: boolean;
  isEraserUsed: boolean;

  isContactActive: boolean;

  silentEraserStart: number | null;
  lastSilentEraserAt: number | null;
  isSilentEraserCertain: boolean;
}

const SIDE_BUTTON_BIT = 2;
const ERASER_BIT = 32;

const LIGHT_TOUCH_MS = 25;
const ERASER_GAP_MS = 80;

export function addSample(
  report: PenReport | null,
  { pointerType, pressure, buttons, timeStamp = 0 }: PenSample,
): PenReport {
  const device = pointerType === 'pen' || pointerType === 'touch' ? pointerType : 'mouse';

  const before = report?.device === device ? report : null;
  const isDown = pressure > 0;
  const firstPressure = before?.firstPressure ?? (isDown ? pressure : null);
  const hadRealPressure = before?.hasRealPressure ?? false;

  const isPlainTip = device === 'pen' && buttons === 1;
  const isContactStart = isPlainTip && !(before?.isContactActive ?? false);

  let silentEraserStart: number | null = null;
  let lastSilentEraserAt = before?.lastSilentEraserAt ?? null;
  let isSilentEraserCertain = false;
  let isSilentEraser = false;

  if (isPlainTip && hadRealPressure) {
    if (isContactStart) {
      if (lastSilentEraserAt !== null && timeStamp - lastSilentEraserAt < ERASER_GAP_MS) {
        isSilentEraser = true;
        silentEraserStart = timeStamp;
        isSilentEraserCertain = true;
        lastSilentEraserAt = timeStamp;
      } else if (pressure === 0) {
        isSilentEraser = true;
        silentEraserStart = timeStamp;
        isSilentEraserCertain = false;
      }
    } else if (before?.silentEraserStart !== null && before?.silentEraserStart !== undefined) {
      const elapsed = timeStamp - before.silentEraserStart;
      if (before.isSilentEraserCertain || elapsed >= LIGHT_TOUCH_MS) {
        isSilentEraser = true;
        silentEraserStart = before.silentEraserStart;
        isSilentEraserCertain = true;
        lastSilentEraserAt = timeStamp;
      } else if (pressure === 0) {
        isSilentEraser = true;
        silentEraserStart = before.silentEraserStart;
        isSilentEraserCertain = false;
      }
    }
  }

  return {
    device,
    pressure,
    firstPressure,
    hasRealPressure: hadRealPressure || (isDown && pressure !== firstPressure),
    isSideButtonHeld: (buttons & SIDE_BUTTON_BIT) !== 0,
    isEraserUsed: (buttons & ERASER_BIT) !== 0 || isSilentEraser,
    isContactActive: isPlainTip,
    silentEraserStart,
    lastSilentEraserAt,
    isSilentEraserCertain,
  };
}

export function adviceFor({ device, firstPressure, hasRealPressure }: PenReport): string | null {
  if (device === 'mouse') {
    return 'This arrives as a mouse. If you are using a pen, look for “Windows Ink” in the settings of its driver and turn it on.';
  }
  if (device === 'pen' && firstPressure !== null && !hasRealPressure) {
    return 'No change in pressure so far, so all lines get the same width. Press harder and softer; if nothing changes, check the driver of your tablet.';
  }
  return null;
}
