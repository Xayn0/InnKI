/** What the browser says about a pen, collected while the user tries it out. Pure functions. */

/** The parts of a PointerEvent that matter here. */
export interface PenSample {
  pointerType: string;
  pressure: number;
  buttons: number;
  timeStamp?: number;
}

export interface PenReport {
  device: 'pen' | 'touch' | 'mouse';
  /** From 0 to 1, right now. */
  pressure: number;
  /** Whether the pressure ever changed while the pen was down. */
  hasRealPressure: boolean;
  /** The first pressure of the pen when it was down, to compare the others with. */
  firstPressure: number | null;
  isSideButtonHeld: boolean;
  isEraserUsed: boolean;
  /** Tracks XP-Pen silent eraser across hover-to-touch transitions (matches PointerRouter.ts). */
  silentEraserStart: number | null;
  lastSilentEraserAt: number | null;
  isSilentEraserCertain: boolean;
}

/** Bits of `buttons`, read like the canvas does (canvas/engine/input/classifyPointer.ts). */
const SIDE_BUTTON_BIT = 2;
const ERASER_BIT = 32;
/** Matches LIGHT_TOUCH_MS and ERASER_GAP_MS in canvas/engine/input/PointerRouter.ts. */
const LIGHT_TOUCH_MS = 25;
const ERASER_GAP_MS = 80;

export function addSample(
  report: PenReport | null,
  { pointerType, pressure, buttons, timeStamp = 0 }: PenSample,
): PenReport {
  const device = pointerType === 'pen' || pointerType === 'touch' ? pointerType : 'mouse';
  // Another device starts a new report.
  const before = report?.device === device ? report : null;
  const isDown = pressure > 0;
  const firstPressure = before?.firstPressure ?? (isDown ? pressure : null);
  const hadRealPressure = before?.hasRealPressure ?? false;

  let silentEraserStart: number | null = null;
  let lastSilentEraserAt = before?.lastSilentEraserAt ?? null;
  let isSilentEraserCertain = false;
  let isSilentEraser = false;

  // The eraser button of some pens, such as XP-Pen's, only shows as a tip that touches with no
  // pressure while hovering, and stays latched when the pen is then pressed onto the pad.
  if (device === 'pen' && hadRealPressure && buttons === 1) {
    if (pressure === 0) {
      isSilentEraser = true;
      silentEraserStart = before?.silentEraserStart ?? timeStamp;
      isSilentEraserCertain =
        Boolean(before?.isSilentEraserCertain) || timeStamp - silentEraserStart >= LIGHT_TOUCH_MS;
      if (isSilentEraserCertain) lastSilentEraserAt = timeStamp;
    } else if (
      before?.isSilentEraserCertain ||
      (lastSilentEraserAt !== null && timeStamp - lastSilentEraserAt < ERASER_GAP_MS)
    ) {
      isSilentEraser = true;
      silentEraserStart = before?.silentEraserStart ?? timeStamp;
      isSilentEraserCertain = true;
      lastSilentEraserAt = timeStamp;
    }
  }

  return {
    device,
    pressure,
    firstPressure,
    hasRealPressure: hadRealPressure || (isDown && pressure !== firstPressure),
    isSideButtonHeld: (buttons & SIDE_BUTTON_BIT) !== 0,
    isEraserUsed: (buttons & ERASER_BIT) !== 0 || isSilentEraser,
    silentEraserStart,
    lastSilentEraserAt,
    isSilentEraserCertain,
  };
}

/** What to do when the pen does not arrive as a pen. Null when there is nothing to say. */
export function adviceFor({ device, firstPressure, hasRealPressure }: PenReport): string | null {
  if (device === 'mouse') {
    return 'This arrives as a mouse. If you are using a pen, look for “Windows Ink” in the settings of its driver and turn it on.';
  }
  if (device === 'pen' && firstPressure !== null && !hasRealPressure) {
    return 'No change in pressure so far, so all lines get the same width. Press harder and softer; if nothing changes, check the driver of your tablet.';
  }
  return null;
}
