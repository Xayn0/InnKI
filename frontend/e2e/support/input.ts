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

/** So soon after writing, touches are taken for the resting hand and not for a tap. */
const PALM_REJECTION_MS = 1100;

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

export function drawWithFinger(page: Page, path: Point[]): Promise<void> {
  return followWithFinger(page, path);
}

/**
 * Writes with a finger, or with one of the many styluses that count as one, while the side of the
 * hand comes to rest on the screen halfway through.
 */
export function writeWithRestingHand(page: Page, path: Point[], hand: Point): Promise<void> {
  return followWithFinger(page, path, hand);
}

async function followWithFinger(page: Page, path: Point[], hand?: Point): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(({ x, y }, id) => ({ x, y, id, radiusX: 8, radiusY: 8 })),
    });
  const halfway = Math.ceil(path.length / 2);
  for (const [index, point] of path.entries()) {
    const lands = index === 0 || (hand !== undefined && index === halfway);
    const contacts = hand && index >= halfway ? [point, hand] : [point];
    await send(lands ? 'touchStart' : 'touchMove', contacts);
  }
  await send('touchEnd', []);
  await session.detach();
}

interface Finger {
  /** Slides there in small steps. */
  moveTo(point: Point): Promise<void>;
  lift(): Promise<void>;
}

/** Puts a finger down that stays there, for gestures that a test looks at halfway through. */
export async function putFingerDown(page: Page, at: Point): Promise<Finger> {
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove', { x, y }: Point) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [{ x, y, id: 0, radiusX: 8, radiusY: 8 }],
    });
  let current = at;
  await send('touchStart', at);
  return {
    async moveTo(point) {
      for (const step of line(current, point).slice(1)) await send('touchMove', step);
      current = point;
    },
    async lift() {
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await session.detach();
    },
  };
}

/** Two fingers beside `center` that change their distance. */
export async function pinch(
  page: Page,
  center: Point,
  { from, to }: { from: number; to: number },
): Promise<void> {
  const session = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove', distance: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [-0.5, 0.5].map((side, id) => ({
        x: center.x + side * distance,
        y: center.y,
        id,
        radiusX: 8,
        radiusY: 8,
      })),
    });
  await send('touchStart', from);
  for (const { x } of line({ x: from, y: 0 }, { x: to, y: 0 }).slice(1)) await send('touchMove', x);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await session.detach();
}
