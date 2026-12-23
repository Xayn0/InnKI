import { afterEach, expect, it, vi } from 'vitest';

/** Every window has a copy of the module of its own. */
async function openWindow() {
  vi.resetModules();
  return import('./otherWindows');
}

const answering: BroadcastChannel[] = [];

/** Node waits for open channels at the end of the tests. */
class ClosableChannel extends BroadcastChannel {
  constructor(name: string) {
    super(name);
    answering.push(this);
  }
}
vi.stubGlobal('BroadcastChannel', ClosableChannel);

afterEach(() => answering.splice(0).forEach((channel) => channel.close()));

it('asks every other window to save, and collects what they could not save', async () => {
  const saveHere = vi.fn(async () => ['here']);
  const [here, second, third] = [await openWindow(), await openWindow(), await openWindow()];
  here.answerOtherWindows(saveHere);
  second.answerOtherWindows(async () => []);
  third.answerOtherWindows(async () => {
    // Longer than a window has to react.
    await new Promise((resolve) => setTimeout(resolve, 400));
    return ['unsaved'];
  });

  expect(await here.askOtherWindowsToSave()).toEqual(['unsaved']);
  expect(saveHere).not.toHaveBeenCalled();
});

it('does not wait for long when there is no other window', async () => {
  const { askOtherWindowsToSave } = await openWindow();
  const start = performance.now();
  expect(await askOtherWindowsToSave()).toEqual([]);
  expect(performance.now() - start).toBeLessThan(1000);
});
