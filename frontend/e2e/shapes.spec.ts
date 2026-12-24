import { expect, type Page } from '@playwright/test';
import { expectInk, expectSavedElements, openEmptyDraft, tool } from './support/app.ts';
import { circle, drawWithPen, line, type Point } from './support/input.ts';
import { test } from './support/test.ts';

/** Draws a stroke with a pen, holds at the last point, optionally drags after snapping, then lifts. */
async function drawAndHold(
  page: Page,
  path: Point[],
  options: { holdMs?: number; dragTo?: Point; pointerType?: 'pen' | 'mouse' } = {},
): Promise<void> {
  const { holdMs = 750, dragTo, pointerType = 'pen' } = options;
  const [first, ...rest] = path;
  const last = path.at(-1);
  if (!first || !last) throw new Error('A stroke needs at least one point.');

  const session = await page.context().newCDPSession(page);
  const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', { x, y }: Point) =>
    session.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      pointerType,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      force: type === 'mouseReleased' ? 0 : 0.5,
      clickCount: 1,
    });

  await send('mousePressed', first);
  for (const point of rest) await send('mouseMoved', point);
  await page.waitForTimeout(holdMs);
  let end = last;
  if (dragTo) {
    for (const point of line(last, dragTo, 8).slice(1)) await send('mouseMoved', point);
    end = dragTo;
  }
  await send('mouseReleased', end);
  await session.detach();
}

function wobblyLine(from: Point, to: Point, sway: number, steps = 16): Point[] {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    return {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t + Math.sin(t * Math.PI * 2) * sway,
    };
  });
}

function polyline(vertices: Point[], perEdge = 10): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < vertices.length; i += 1) {
    const seg = line(vertices[i]!, vertices[i + 1]!, perEdge);
    out.push(...(i === 0 ? seg : seg.slice(1)));
  }
  return out;
}

test('holding a rough line snaps it straight, dragging adjusts it, and undo restores the rough stroke first', async ({
  page,
}) => {
  await openEmptyDraft(page);

  // Wobbly near-horizontal line: dips 12 px down at x=450 and rises 12 px up at x=650.
  const rough = wobblyLine({ x: 350, y: 300 }, { x: 750, y: 310 }, 12);
  await drawAndHold(page, rough, { dragTo: { x: 920, y: 306 } });

  // Snapped horizontal at y=300 and stretched to x=920.
  await expectInk(page, { x: 550, y: 300 });
  await expectInk(page, { x: 880, y: 300 });
  await expectInk(page, { x: 450, y: 314 }, false);

  // First undo returns to the rough drawing (which does not reach x=880 and dips at x=450).
  await page.keyboard.press('Control+z');
  await expectInk(page, { x: 880, y: 300 }, false);
  await expectInk(page, { x: 450, y: 314 });

  // Second undo removes the stroke completely.
  await page.keyboard.press('Control+z');
  await expectInk(page, { x: 450, y: 314 }, false);
  await expectInk(page, { x: 550, y: 300 }, false);
});

test('recognizes rectangle, triangle, circle and single-stroke arrow on hold', async ({ page }) => {
  await openEmptyDraft(page);

  // Rectangle (top-left of canvas).
  const rect = polyline([
    { x: 360, y: 180 },
    { x: 540, y: 185 },
    { x: 536, y: 300 },
    { x: 358, y: 296 },
    { x: 360, y: 180 },
  ]);
  await drawAndHold(page, rect);
  await expectInk(page, { x: 450, y: 182 });
  await expectInk(page, { x: 538, y: 240 });

  // Triangle (top-right).
  const tri = polyline([
    { x: 760, y: 170 },
    { x: 870, y: 310 },
    { x: 650, y: 314 },
    { x: 760, y: 170 },
  ]);
  await drawAndHold(page, tri);
  await expectInk(page, { x: 760, y: 312 });

  // Circle (bottom-left), stretched larger while still holding.
  const oval = circle({ x: 440, y: 500 }, 60);
  await drawAndHold(page, oval, { dragTo: { x: 540, y: 500 } });
  await expectInk(page, { x: 538, y: 500 });

  // Single-stroke arrow (bottom-right).
  const arrow = polyline([
    { x: 680, y: 500 },
    { x: 900, y: 504 },
    { x: 875, y: 488 },
    { x: 900, y: 504 },
    { x: 875, y: 518 },
  ]);
  await drawAndHold(page, arrow);
  await expectInk(page, { x: 780, y: 500 });
  await expectInk(page, { x: 882, y: 492 });
  await expectInk(page, { x: 882, y: 509 });
  await expectSavedElements(page, 4);
});

test('leaves handwriting untouched on pause and respects the setting in Pen and touch', async ({
  page,
}) => {
  await openEmptyDraft(page);

  // Small curved letter "c" paused at the end: stays ink (one undo removes it completely).
  const letterC: Point[] = Array.from({ length: 14 }, (_, i) => {
    const a = 0.4 * Math.PI + (1.2 * Math.PI * i) / 13;
    return { x: 460 + Math.cos(a) * 14, y: 260 + Math.sin(a) * 18 };
  });
  await drawAndHold(page, letterC, { holdMs: 800 });
  await expectInk(page, { x: 446, y: 260 });
  await page.keyboard.press('Control+z');
  await expectInk(page, { x: 446, y: 260 }, false);

  // Settings > Pen and touch shows the switch (on by default) and the gesture line.
  await page.keyboard.press('Control+,');
  await page.getByRole('tab', { name: 'Pen and touch' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  const toggle = settings.getByRole('switch', { name: 'Hold for clean shapes' });
  await expect(toggle).toBeChecked();
  await expect(settings.getByText('Clean shape', { exact: true })).toBeVisible();

  // Turning it off prevents snapping and persists across reload.
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.keyboard.press('Escape');

  await drawAndHold(page, wobblyLine({ x: 380, y: 360 }, { x: 740, y: 368 }, 10), { holdMs: 800 });
  // Only one undo step because no shape snap happened.
  await page.keyboard.press('Control+z');
  await expectInk(page, { x: 560, y: 364 }, false);

  await page.reload();
  // Shortcuts work once the app is there.
  await expect(page.getByRole('toolbar', { name: 'Drawing tools' })).toBeVisible();
  await page.keyboard.press('Control+,');
  await page.getByRole('tab', { name: 'Pen and touch' }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'Settings' })
      .getByRole('switch', { name: 'Hold for clean shapes' }),
  ).not.toBeChecked();
});

test('produces identical pixels for normal writing with Hold for clean shapes on and off', async ({
  page,
}) => {
  await openEmptyDraft(page);
  const clip = { x: 360, y: 220, width: 320, height: 140 };
  const strokes = [
    wobblyLine({ x: 390, y: 280 }, { x: 600, y: 290 }, 14, 20),
    circle({ x: 640, y: 290 }, 22, 24),
  ];

  // Draw with feature ON (default), without holding.
  for (const stroke of strokes) await drawWithPen(page, stroke);
  await expectInk(page, { x: 495, y: 285 });
  const pixelsOn = await page.screenshot({ clip });

  // Undo both strokes, turn feature OFF, and replay the exact same strokes.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expectInk(page, { x: 495, y: 285 }, false);

  await page.keyboard.press('Control+,');
  await page.getByRole('tab', { name: 'Pen and touch' }).click();
  await page
    .getByRole('dialog', { name: 'Settings' })
    .getByRole('switch', { name: 'Hold for clean shapes' })
    .click();
  await page.keyboard.press('Escape');

  for (const stroke of strokes) await drawWithPen(page, stroke);
  await expectInk(page, { x: 495, y: 285 });
  const pixelsOff = await page.screenshot({ clip });

  expect(pixelsOn.equals(pixelsOff)).toBe(true);
});

test('works with the highlighter as well as the pen', async ({ page }) => {
  await openEmptyDraft(page);
  await tool(page, 'Highlighter').click();
  await drawAndHold(page, wobblyLine({ x: 380, y: 300 }, { x: 740, y: 312 }, 10));
  await expectSavedElements(page, 1);
  // First undo returns to rough highlighter stroke (element still exists), second removes it.
  await page.keyboard.press('Control+z');
  await expectSavedElements(page, 1);
  await page.keyboard.press('Control+z');
  await expectSavedElements(page, 0);
});
