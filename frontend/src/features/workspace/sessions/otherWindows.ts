/**
 * Lets the windows of this browser save their documents together. Signing out in one of them signs all
 * of them out, and after that nothing can be saved to the account any more.
 */
import { nanoid } from 'nanoid';

type Message =
  | { type: 'save'; request: string; from: string }
  /** Sent at once, so that the one who asks knows how many answers to expect. */
  | { type: 'saving'; request: string; from: string }
  | { type: 'saved'; request: string; from: string; unsaved: string[] };

const CHANNEL = 'innki.save';
const THIS_WINDOW = nanoid();
/** How long a window has to react. Browsers freeze windows that were in the background for long. */
const REACTION_MS = 250;
/** How long saving may take. A window that needs longer counts as not saved. */
const SAVING_MS = 10_000;

/** Saves with `save` whenever another window asks. It returns the ids of what could not be saved. */
export function answerOtherWindows(save: () => Promise<string[]>): void {
  const channel = openChannel();
  if (!channel) return;
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type !== 'save' || data.from === THIS_WINDOW) return;
    const answer = { request: data.request, from: THIS_WINDOW };
    const send = (message: Message) => channel.postMessage(message);
    send({ type: 'saving', ...answer });
    void save().then((unsaved) => send({ type: 'saved', ...answer, unsaved }));
  };
}

/** Resolves to the ids of what other windows could not save. */
export function askOtherWindowsToSave(): Promise<string[]> {
  const channel = openChannel();
  if (!channel) return Promise.resolve([]);
  const request = nanoid();
  const busy = new Set<string>();
  const unsaved = new Set<string>();

  return new Promise((resolve) => {
    let hasWaited = false;
    const finish = () => {
      clearTimeout(limit);
      channel.close();
      resolve([...unsaved]);
    };
    const finishIfDone = () => {
      if (hasWaited && busy.size === 0) finish();
    };
    const limit = setTimeout(() => {
      // Nobody knows which documents these windows are still saving.
      for (const window of busy) unsaved.add(window);
      finish();
    }, SAVING_MS);
    setTimeout(() => {
      hasWaited = true;
      finishIfDone();
    }, REACTION_MS);

    channel.onmessage = ({ data }: MessageEvent<Message>) => {
      if (data.type === 'save' || data.request !== request) return;
      if (data.type === 'saving') busy.add(data.from);
      else {
        busy.delete(data.from);
        for (const id of data.unsaved) unsaved.add(id);
        finishIfDone();
      }
    };
    channel.postMessage({ type: 'save', request, from: THIS_WINDOW } satisfies Message);
  });
}

/** Null in browsers without support. There, every window is on its own. */
function openChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
}
