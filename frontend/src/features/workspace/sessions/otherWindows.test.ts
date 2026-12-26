import { afterEach, expect, it, vi } from 'vitest';

async function openWindow() {
  vi.resetModules();
  return import('./otherWindows');
}

const answering: BroadcastChannel[] = [];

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
