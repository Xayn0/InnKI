import { expectInk, openEmptyDraft, tool } from './support/app.ts';
import { line, writeWithRestingHand } from './support/input.ts';
import { test } from './support/test.ts';

test('a hand that touches the screen while writing does not remove the stroke', async ({
  page,
}) => {
  await openEmptyDraft(page);
  // Without real pressure, a fast stroke gets thin; a thick pen stays visible to the end.
  await tool(page, 'Large').click();
  await writeWithRestingHand(page, line({ x: 400, y: 350 }, { x: 600, y: 350 }), {
    x: 720,
    y: 620,
  });
  await expectInk(page, { x: 420, y: 350 });
  await expectInk(page, { x: 580, y: 350 });
});
