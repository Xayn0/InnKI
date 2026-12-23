/**
 * Pen and touch input. Playwright has no API for either beyond a tap, so this talks to Chromium
 * directly. The events arrive like those of real hardware, with pressure and contact sizes.
 */
import type { Page } from '@playwright/test';

export interface Point {
  x: number;
  y: number;
}

export function line(from: Point, to: Point, steps = 10): Point[] {
  return Array.from({ length: steps + 1 }, (_, index) => ({
    x: from.x + ((to.x - from.x) * index) / steps,
    y: from.y + ((to.y - from.y) * index) / steps,
  }));
}

export function circle(center: Point, radius: number, steps = 32): Point[] {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = (2 * Math.PI * index) / steps;
    return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
  });
}

/** Puts the pen down, follows the path and lifts the pen. */
export async function drawWithPen(page: Page, path: Point[]): Promise<void> {
  const [first, ...rest] = path;
  const last = path.at(-1);
  if (!first || !last) throw new Error('A stroke needs at least one point.');

  const session = await page.context().newCDPSession(page);
  const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', { x, y }: Point) =>
    session.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      pointerType: 'pen',
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      force: type === 'mouseReleased' ? 0 : 0.5,
      clickCount: 1,
    });
  await send('mousePressed', first);
  for (const point of rest) await send('mouseMoved', point);
  await send('mouseReleased', last);
  await session.detach();
}

/** Touches are taken for the resting hand until the pen has been gone for this long. */
const PALM_REJECTION_MS = 350;

/** Puts one finger on each of the points at the same time, and lets go. */
export async function tapWithFingers(page: Page, points: Point[]): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const touchPoints = points.map(({ x, y }, id) => ({ x, y, id, radiusX: 8, radiusY: 8 }));
  await page.waitForTimeout(PALM_REJECTION_MS);
  // Sent together, because a touch that lasts too long is not a tap.
  await Promise.all([
    session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints }),
    session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
  ]);
  await session.detach();
}
