/** The user's own words have to survive a reload, sent or not. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AssistantStore from './assistantStore';
import type * as Thread from './thread';

const DOC = 'doc';
const request = { mode: 'agent' as const, model: 'auto' };

let store: typeof AssistantStore;
let thread: typeof Thread;

/** Everything in memory is gone. */
async function reload() {
  vi.resetModules();
  store = await import('./assistantStore');
  thread = await import('./thread');
}

const typed = () => store.getSession(DOC).draft;

function ask(question: string, finish = (answer: Thread.AssistantMessage) => answer) {
  const [asked, answer] = thread.newExchange(question, request);
  store.setMessages(DOC, 'first', [...store.getSession(DOC).thread, asked, finish(answer)]);
}

beforeEach(async () => {
  localStorage.clear();
  await reload();
  store.hydrateThread(DOC, []);
});

afterEach(() => localStorage.clear());

describe('after a reload', () => {
  it('text that was not sent is still in the field, until it is sent or deleted', async () => {
    store.updateSession(DOC, { draft: 'Is this right?' });
    await reload();
    store.hydrateThread(DOC, []);
    expect(typed()).toBe('Is this right?');

    store.updateSession(DOC, { draft: '' });
    await reload();
    store.hydrateThread(DOC, []);
    expect(typed()).toBe('');
    expect(localStorage).toHaveLength(0);
  });

  it('a question that was being answered can be sent again', async () => {
    ask('List the subsets');
    store.updateSession(DOC, { draft: 'And how many?' });
    await reload();
    store.hydrateThread(DOC, []);
    expect(typed()).toBe('List the subsets\n\nAnd how many?');
    // The unfinished exchange itself is not part of the conversation.
    expect(store.getSession(DOC).thread).toEqual([]);
  });

  it('a question whose answer failed can be sent again', async () => {
    const failure = { code: 'network', message: 'Offline.' } as const;
    ask('List the subsets', (answer) => thread.finishAnswer(answer, { status: 'failed', failure }));
    await reload();
    store.hydrateThread(DOC, []);
    expect(typed()).toBe('List the subsets');
  });

  it('a question with an answer does not come back', async () => {
    ask('List the subsets');
    ask('Again', (answer) =>
      thread.finishAnswer({ ...answer, text: 'Eight.' }, { status: 'done' }),
    );
    await reload();
    store.hydrateThread(DOC, []);
    expect(typed()).toBe('');
  });
});

it('does not overwrite what the user is typing when the document is opened again', () => {
  store.updateSession(DOC, { draft: 'Half a sen' });
  store.hydrateThread(DOC, []);
  expect(typed()).toBe('Half a sen');
});

it('forgets the words along with their document', () => {
  store.updateSession(DOC, { draft: 'Is this right?' });
  store.dropSession(DOC);
  expect(localStorage).toHaveLength(0);
});

it('does not show them to another account', async () => {
  store.updateSession(DOC, { draft: 'Is this right?' });
  await reload();
  const [key = ''] = Object.keys(localStorage);
  localStorage.setItem(key, JSON.stringify({ owner: 'ada', value: 'Is this right?' }));
  store.hydrateThread(DOC, []);
  expect(typed()).toBe('');
});
