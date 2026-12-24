/**
 * Pen and touch input. Playwright has no API for either beyond a tap. Chromium takes them over its
 * debugging protocol, and they arrive like those of real hardware, with pressure and contact sizes.
 * In other browsers they are made in the page (syntheticPointer.ts).
 */
import type { Page } from '@playwright/test';
import { dispatchPointers, type PointerAction } from './syntheticPointer.ts';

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

  const pen = await holdPen(page);
  await pen.send('pointerdown', first);
  for (const point of rest) await pen.send('pointermove', point);
  await pen.send('pointerup', last);
  await pen.putAway();
}

/** Draws with the pen and holds still at the end, optionally dragging from there, before lifting. */
export async function drawAndHold(
  page: Page,
  path: Point[],
  { holdMs = 750, dragTo }: { holdMs?: number; dragTo?: Point } = {},
): Promise<void> {
  const [first, ...rest] = path;
  const last = path.at(-1);
  if (!first || !last) throw new Error('A stroke needs at least one point.');

  const pen = await holdPen(page);
  await pen.send('pointerdown', first);
  for (const point of rest) await pen.send('pointermove', point);
  await page.waitForTimeout(holdMs);
  if (dragTo) {
    for (const point of line(last, dragTo, 8).slice(1)) await pen.send('pointermove', point);
  }
  await pen.send('pointerup', dragTo ?? last);
  await pen.putAway();
}

/** So soon after writing, touches are taken for the resting hand and not for a tap. */
const PALM_REJECTION_MS = 1100;

/** Puts one finger on each of the points at the same time, and lets go. */
export async function tapWithFingers(page: Page, points: Point[]): Promise<void> {
  const screen = await openTouchscreen(page);
  await page.waitForTimeout(PALM_REJECTION_MS);
  // Sent together, because a touch that lasts too long is not a tap.
  await Promise.all([screen.show(points), screen.show([])]);
  await screen.close();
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
  const screen = await openTouchscreen(page);
  const halfway = Math.ceil(path.length / 2);
  for (const [index, point] of path.entries()) {
    await screen.show(hand && index >= halfway ? [point, hand] : [point]);
  }
  await screen.show([]);
  await screen.close();
}

interface Finger {
  /** Slides there in small steps. */
  moveTo(point: Point): Promise<void>;
  lift(): Promise<void>;
}

/** Puts a finger down that stays there, for gestures that a test looks at halfway through. */
export async function putFingerDown(page: Page, at: Point): Promise<Finger> {
  const screen = await openTouchscreen(page);
  let current = at;
  await screen.show([at]);
  return {
    async moveTo(point) {
      for (const step of line(current, point).slice(1)) await screen.show([step]);
      current = point;
    },
    async lift() {
      await screen.show([]);
      await screen.close();
    },
  };
}

/** Two fingers beside `center` that change their distance. */
export async function pinch(
  page: Page,
  center: Point,
  { from, to }: { from: number; to: number },
): Promise<void> {
  const screen = await openTouchscreen(page);
  for (const { x: distance } of line({ x: from, y: 0 }, { x: to, y: 0 })) {
    await screen.show([-0.5, 0.5].map((side) => ({ x: center.x + side * distance, y: center.y })));
  }
  await screen.show([]);
  await screen.close();
}

interface Pen {
  send(type: PointerAction['type'], at: Point): Promise<void>;
  putAway(): Promise<void>;
}

async function holdPen(page: Page): Promise<Pen> {
  if (!isChromium(page)) {
    return {
      send: (type, at) => dispatchPointers(page, [{ type, pointerType: 'pen', ...at }]),
      putAway: () => Promise.resolve(),
    };
  }
  const session = await page.context().newCDPSession(page);
  const MOUSE_EVENTS = {
    pointerdown: 'mousePressed',
    pointermove: 'mouseMoved',
    pointerup: 'mouseReleased',
  } as const;
  return {
    async send(type, { x, y }) {
      const isLifted = type === 'pointerup';
      await session.send('Input.dispatchMouseEvent', {
        type: MOUSE_EVENTS[type],
        x,
        y,
        pointerType: 'pen',
        button: 'left',
        buttons: isLifted ? 0 : 1,
        force: isLifted ? 0 : 0.5,
        clickCount: 1,
      });
    },
    putAway: () => session.detach(),
  };
}

interface Touchscreen {
  /** The fingers that are on the screen now, always listed in the same order. */
  show(contacts: Point[]): Promise<void>;
  close(): Promise<void>;
}

async function openTouchscreen(page: Page): Promise<Touchscreen> {
  let before: Point[] = [];
  /** Tells what has happened since the last call. */
  const change = (contacts: Point[]) => {
    const previous = before;
    before = contacts;
    return { previous, hasLanded: contacts.length > previous.length };
  };

  if (!isChromium(page)) {
    return {
      show(contacts) {
        const { previous } = change(contacts);
        const actions = Array.from(
          { length: Math.max(previous.length, contacts.length) },
          (_, finger): PointerAction => {
            const at = contacts[finger];
            const type = !at ? 'pointerup' : previous[finger] ? 'pointermove' : 'pointerdown';
            const point = at ?? (previous[finger] as Point);
            return { type, pointerType: 'touch', finger, ...point };
          },
        );
        return dispatchPointers(page, actions);
      },
      close: () => Promise.resolve(),
    };
  }
  const session = await page.context().newCDPSession(page);
  return {
    async show(contacts) {
      const { hasLanded } = change(contacts);
      await session.send('Input.dispatchTouchEvent', {
        type: hasLanded ? 'touchStart' : contacts.length > 0 ? 'touchMove' : 'touchEnd',
        touchPoints: contacts.map(({ x, y }, id) => ({ x, y, id, radiusX: 8, radiusY: 8 })),
      });
    },
    close: () => session.detach(),
  };
}

/** Only Chromium has a protocol that takes pen and touch input. */
function isChromium(page: Page): boolean {
  return page.context().browser()?.browserType().name() === 'chromium';
}
