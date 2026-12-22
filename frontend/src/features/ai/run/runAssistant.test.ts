import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, AgentRunRequest } from '../protocol';
import {
  getSession,
  isRunning,
  subscribeToThread,
  useAssistantStore,
} from '../state/assistantStore';
import { useSettingsStore } from '../state/settingsStore';
import type { AssistantMessage } from '../state/thread';
import { openScene, rect, sceneOf, stroke } from '../testing/fixtures';
import { rejectPending } from './pendingChanges';
import { retryAssistant, runAssistant, startNewThread, stopAssistant } from './runAssistant';

vi.mock('@/features/auth', () => ({ getAccessToken: async () => null }));
vi.mock('@/features/blocks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sizeBlock: async () => ({ width: 200, height: 100 }),
}));

const DOC = 'doc';
const question = { documentId: DOC, documentTitle: 'Sets', instruction: 'List the subsets' };
const write: AgentEvent = {
  type: 'proposal',
  proposal: {
    id: 'p1',
    kind: 'write',
    markdown: '$x$',
    anchor: { regionId: 'ink-1' },
    placement: 'right',
    width: 'medium',
  },
};

/** Requests received by the fake server, and the stream of the latest one. */
let requests: AgentRunRequest[];
let stream: ReadableStreamDefaultController<Uint8Array>;
let canvas: ReturnType<typeof openScene>;

const send = (event: AgentEvent) =>
  stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
const lastAnswer = () => getSession(DOC).thread.at(-1) as AssistantMessage;
const requestArrives = (count = 1) => vi.waitFor(() => expect(requests).toHaveLength(count));

beforeEach(() => {
  // jsdom has no layout, so nothing counts as visible.
  Element.prototype.checkVisibility = () => false;
  requests = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, { body, signal }: RequestInit) => {
      requests.push(JSON.parse(String(body)) as AgentRunRequest);
      const content = new ReadableStream<Uint8Array>({
        start(controller) {
          stream = controller;
          signal?.addEventListener('abort', () => controller.error(signal.reason));
        },
      });
      return new Response(content);
    }),
  );
  canvas = openScene(DOC, sceneOf(stroke('line', rect(100, 100, 200, 30))));
});

afterEach(() => {
  stopAssistant(DOC);
  rejectPending(DOC);
  canvas.close();
  useAssistantStore.setState({ sessions: {} });
  useSettingsStore.setState({ autoAccept: false });
  vi.unstubAllGlobals();
});

describe('runAssistant', () => {
  it('describes the canvas in pixels and never sends world coordinates', async () => {
    const run = runAssistant(question);
    await requestArrives();
    expect(requests[0]).toMatchObject({
      instruction: 'List the subsets',
      model: 'auto',
      canvas: { documentTitle: 'Sets', regions: [{ id: 'ink-1', kind: 'ink' }] },
    });
    expect(JSON.stringify(requests[0])).not.toContain('worldRect');
    send({ type: 'run.completed' });
    await run;
  });

  it('turns proposals into ghosts and finishes the answer', async () => {
    const run = runAssistant(question);
    await requestArrives();
    send(write);
    send({ type: 'run.completed' });
    await run;
    expect(canvas.store.getState().preview).toHaveLength(1);
    expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 1 });
  });

  it('puts results on the canvas right away with auto-accept', async () => {
    useSettingsStore.setState({ autoAccept: true });
    const run = runAssistant(question);
    await requestArrives();
    send(write);
    send({ type: 'run.completed' });
    await run;
    expect(canvas.store.getState().scene.order).toHaveLength(2);
    expect(getSession(DOC).pending).toEqual([]);
  });

  it('goes on while the tab of the document is closed', async () => {
    const run = runAssistant(question);
    await requestArrives();
    canvas.close();
    send(write);
    send({ type: 'run.completed' });
    await run;
    expect(getSession(DOC).pending).toHaveLength(1);
  });

  it('keeps what already arrived when it is stopped', async () => {
    const run = runAssistant(question);
    await requestArrives();
    send(write);
    await vi.waitFor(() => expect(lastAnswer().changeCount).toBe(1));
    stopAssistant(DOC);
    await run;
    expect(lastAnswer().status).toBe('stopped');
    expect(getSession(DOC).pending).toHaveLength(1);
  });

  it('does not mix up runs when a new conversation starts during one', async () => {
    const first = runAssistant(question);
    await requestArrives();
    startNewThread(DOC);
    const second = runAssistant({ ...question, instruction: 'Something else' });
    await first;
    expect(isRunning(DOC)).toBe(true);
    await requestArrives(2);
    send({ type: 'run.completed' });
    await second;
    expect(getSession(DOC).thread).toHaveLength(2);
    expect(lastAnswer().status).toBe('done');
  });

  it('asks again in place of a failed answer', async () => {
    const run = runAssistant({ ...question, mode: 'ask' });
    await requestArrives();
    send({ type: 'run.failed', error: { code: 'rate_limited', message: 'Busy.' } });
    await run;
    expect(lastAnswer().failure?.code).toBe('rate_limited');

    retryAssistant(DOC, 'Sets');
    await requestArrives(2);
    expect(requests[1]).toMatchObject({ mode: 'ask', history: [] });
    expect(getSession(DOC).thread).toHaveLength(2);
    send({ type: 'run.completed' });
    await vi.waitFor(() => expect(isRunning(DOC)).toBe(false));
  });

  it('reports the thread for saving once, when the answer is complete', async () => {
    const save = vi.fn();
    const unsubscribe = subscribeToThread(DOC, save);
    const run = runAssistant(question);
    await requestArrives();
    send({ type: 'message.delta', text: 'Done' });
    send({ type: 'message.delta', text: '.' });
    send({ type: 'run.completed' });
    await run;
    unsubscribe();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]?.[0]).toMatchObject([
      { role: 'user', text: 'List the subsets' },
      { role: 'assistant', text: 'Done.' },
    ]);
  });
});

describe('results outside the view', () => {
  async function finishRun() {
    // The canvas shows another part of the paper than the one the user asked about.
    canvas.close();
    canvas = openScene(DOC, canvas.store.getState().scene, rect(100, 100, 210, 40));
    const run = runAssistant(question);
    await requestArrives();
    return async () => {
      send(write);
      send({ type: 'run.completed' });
      await run;
    };
  }

  it('are brought into view for a user who waits', async () => {
    const finish = await finishRun();
    await finish();
    expect(canvas.revealed).toHaveLength(1);
  });

  it('do not move the paper away under the pen', async () => {
    const finish = await finishRun();
    window.dispatchEvent(new Event('pointerdown'));
    await finish();
    expect(canvas.revealed).toHaveLength(0);
  });
});
