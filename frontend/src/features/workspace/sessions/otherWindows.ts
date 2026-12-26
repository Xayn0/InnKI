import { nanoid } from 'nanoid';

type Message =
  | { type: 'save'; request: string; from: string }
  | { type: 'saving'; request: string; from: string }
  | { type: 'saved'; request: string; from: string; unsaved: string[] };

const CHANNEL = 'innki.save';
const THIS_WINDOW = nanoid();

const REACTION_MS = 250;

const SAVING_MS = 10_000;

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

function openChannel(): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
}
