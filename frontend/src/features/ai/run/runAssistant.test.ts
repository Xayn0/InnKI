import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rectContainsRect } from '@/features/canvas';
import { drawSketch } from '@/features/handwriting';
import { useToastStore } from '@/shared/ui/toastStore';
import type { AgentEvent, AgentRunRequest } from '../protocol';
import {
  getMessages,
  getSession,
  isRunning,
  subscribeToThread,
  useAssistantStore,
} from '../state/assistantStore';
import { useModelStore } from '../state/modelStore';
import { useSettingsStore } from '../state/settingsStore';
import type { AssistantMessage } from '../state/thread';
import { deleteThread } from '../state/threads';
import { block, openScene, rect, sceneOf, stroke } from '../testing/fixtures';
import { onChangePlaced, setDocumentCreator, type CreateDocument } from './runBridge';
import { rejectPending } from './pendingChanges';
import {
  forgetDocument,
  retryAssistant,
  runAssistant,
  startNewThread,
  stopAssistant,
} from './runAssistant';

vi.mock('@/features/auth', () => ({ getAccessToken: async () => null }));
vi.mock('@/features/blocks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sizeBlock: async () => ({ width: 200, height: 100 }),
  sizeBlockAt: async () => [{ width: 200, height: 100 }],
}));

const DOC = 'doc';
const LINE = rect(100, 100, 200, 30);
const question = { documentId: DOC, documentTitle: 'Sets', instruction: 'List the subsets' };
const write = {
  type: 'proposal',
  proposal: {
    id: 'p1',
    kind: 'write',
    style: 'typed',
    markdown: '$x$',
    anchor: { regionId: 'ink-1' },
    placement: 'right',
    width: 'medium',
  },
} satisfies AgentEvent;

let requests: AgentRunRequest[];
let stream: ReadableStreamDefaultController<Uint8Array>;
let canvas: ReturnType<typeof openScene>;

const send = (event: AgentEvent) =>
  stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
const lastAnswer = () => getSession(DOC).thread.at(-1) as AssistantMessage;
const requestArrives = (count = 1) => vi.waitFor(() => expect(requests).toHaveLength(count));

beforeEach(() => {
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
  canvas = openScene(DOC, sceneOf(stroke('line', LINE)));
  useToastStore.setState({ toasts: [] });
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
      version: 7,
      instruction: 'List the subsets',
      model: 'auto',
      canvas: { documentTitle: 'Sets', regions: [{ id: 'ink-1', kind: 'ink', image: 0 }] },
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

  it('still asks before erasing, editing or replacing with auto-accept', async () => {
    useSettingsStore.setState({ autoAccept: true });
    canvas.close();
    canvas = openScene(
      DOC,
      sceneOf(stroke('line', rect(100, 100, 200, 30)), block('b', rect(100, 300, 200, 40), 'old')),
    );
    const before = canvas.store.getState().scene;
    const run = runAssistant(question);
    await requestArrives();
    send({ type: 'proposal', proposal: { id: 'p1', kind: 'erase', regionIds: ['ink-1'] } });
    send({
      type: 'proposal',
      proposal: { id: 'p2', kind: 'edit', blockId: 'b', markdown: 'new' },
    });
    send({
      type: 'proposal',
      proposal: {
        id: 'p3',
        kind: 'replace',
        style: 'typed',
        regionIds: ['ink-1'],
        markdown: 'clean',
      },
    });
    send({ type: 'run.completed' });
    await run;
    expect(canvas.store.getState().scene).toBe(before);
    expect(getSession(DOC).pending.map(({ kind }) => kind)).toEqual(['erase', 'edit', 'replace']);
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

  it('answers in the conversation that the question was asked in', async () => {
    const first = runAssistant(question);
    await requestArrives();
    const firstStream = stream;
    const firstThread = getSession(DOC).threadId;
    startNewThread(DOC);
    const second = runAssistant({ ...question, instruction: 'Something else' });
    await requestArrives(2);

    expect(requests[1]?.history).toEqual([]);

    const encode = (event: AgentEvent) =>
      new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
    firstStream.enqueue(encode({ type: 'message.delta', text: 'Eight.' }));
    firstStream.enqueue(encode({ type: 'run.completed' }));
    await first;
    expect(isRunning(DOC)).toBe(true);
    expect(getMessages(DOC, firstThread).at(-1)).toMatchObject({ status: 'done', text: 'Eight.' });
    expect(useToastStore.getState().toasts[0]?.message).toBe('Answered in another conversation');

    stopAssistant(DOC);
    await second;
    expect(getSession(DOC).thread).toHaveLength(2);
    expect(lastAnswer().status).toBe('stopped');
  });

  it('ends the run of a conversation that is deleted', async () => {
    const run = runAssistant(question);
    await requestArrives();
    deleteThread(DOC, getSession(DOC).threadId);
    await run;
    expect(getSession(DOC).thread).toEqual([]);
    expect(isRunning(DOC)).toBe(false);
  });

  it('tells the AI about its pending results, and lets it replace them', async () => {
    const first = runAssistant(question);
    await requestArrives();
    send(write);
    send({ type: 'run.completed' });
    await first;

    const second = runAssistant({ ...question, instruction: 'No, shorter' });
    await requestArrives(2);
    const pending = requests[1]?.canvas.regions.find((region) => region.pending);
    expect(pending).toMatchObject({ kind: 'block', content: '$x$', image: 0 });
    send({
      type: 'proposal',
      proposal: {
        id: 'p2',
        kind: 'replace',
        style: 'typed',
        regionIds: [pending?.id ?? ''],
        markdown: '$y$',
      },
    });
    send({ type: 'run.completed' });
    await second;
    expect(getSession(DOC).pending).toMatchObject([
      { id: 'p2', kind: 'add', data: { markdown: '$y$' } },
    ]);
  });

  it('tells the AI what became of its earlier changes, if the server understands that', async () => {
    const answerOnce = async (id: string, count: number) => {
      const run = runAssistant(question);
      await requestArrives(count);
      send({ ...write, proposal: { ...write.proposal, id } });
      send({ type: 'run.completed' });
      await run;
    };
    await answerOnce('p1', 1);
    rejectPending(DOC);
    await answerOnce('p2', 2);
    expect(requests[1]?.history).toEqual([
      { role: 'user', text: 'List the subsets' },
      { role: 'assistant', text: '' },
    ]);

    useModelStore.setState({ protocolVersion: 5 });
    await answerOnce('p3', 3);
    const what = 'wrote typed, to the right of what was there, not in it: "$x$"';
    expect(requests[2]?.history.map(({ changes }) => changes)).toEqual([
      undefined,
      [{ what, state: 'rejected' }],
      undefined,
      [{ what, state: 'pending' }],
    ]);
    useModelStore.setState({ protocolVersion: 3 });
  });

  it('coalesces erase of a pending result plus a new write in the same run into one change', async () => {
    const first = runAssistant(question);
    await requestArrives();
    send(write);
    send({ type: 'run.completed' });
    await first;

    const second = runAssistant({ ...question, instruction: 'Make it larger' });
    await requestArrives(2);
    const pending = requests[1]?.canvas.regions.find((region) => region.pending);
    send({
      type: 'proposal',
      proposal: { id: 'e1', kind: 'erase', regionIds: [pending?.id ?? ''] },
    });
    send({
      type: 'proposal',
      proposal: {
        id: 'w2',
        kind: 'write',
        style: 'typed',
        markdown: '$x$',
        anchor: { regionId: 'ink-1' },
        placement: 'auto',
        width: 'medium',
        size: 'larger',
      },
    });
    send({ type: 'run.completed' });
    await second;

    expect(getSession(DOC).pending).toHaveLength(1);
    expect(getSession(DOC).pending[0]).toMatchObject({ id: 'w2', kind: 'add' });
    expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 1 });
  });

  it('coalesces erase of an accepted region plus write inside the same frame into one replace', async () => {
    canvas.close();
    const frame = stroke('frame', rect(100, 100, 500, 300));
    const oldPoem = { ...stroke('old-poem', rect(220, 180, 160, 60)), groupId: 'poem-g' };
    canvas = openScene(DOC, sceneOf(frame, oldPoem));
    useSettingsStore.setState({ autoAccept: true });

    const run = runAssistant({ ...question, instruction: 'Fill the rectangle with a better poem' });
    await requestArrives();
    const regions = requests[0]?.canvas.regions ?? [];
    const frameRegion = regions.find((r) => r.rect.width > 300)?.id ?? 'ink-1';
    const poemRegion = regions.find((r) => r.id !== frameRegion)?.id ?? 'ink-2';

    send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: [poemRegion] } });
    send({
      type: 'proposal',
      proposal: {
        id: 'w1',
        kind: 'write',
        style: 'typed',
        markdown: 'New poem',
        anchor: { regionId: frameRegion },
        placement: 'inside',
        width: 'medium',
        size: 'fill',
      },
    });
    send({ type: 'run.completed' });
    await run;

    expect(getSession(DOC).pending).toHaveLength(1);
    expect(getSession(DOC).pending[0]).toMatchObject({ id: 'w1', kind: 'replace' });
    expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 1 });
  });

  it('takes a write and the erase of an old pending result after it as one change', async () => {
    const first = runAssistant(question);
    await requestArrives();
    send(write);
    send({ type: 'run.completed' });
    await first;
    const [old] = getSession(DOC).pending;

    const second = runAssistant({ ...question, instruction: 'Make it larger' });
    await requestArrives(2);
    const pending = requests[1]?.canvas.regions.find((region) => region.pending);
    send({ type: 'proposal', proposal: { ...write.proposal, id: 'w2', markdown: '$y$' } });
    send({
      type: 'proposal',
      proposal: { id: 'e1', kind: 'erase', regionIds: [pending?.id ?? ''] },
    });
    send({ type: 'run.completed' });
    await second;

    expect(getSession(DOC).pending).toMatchObject([{ id: 'w2', kind: 'add' }]);
    expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 1 });

    const [placed] = getSession(DOC).pending;
    if (old?.kind !== 'add' || placed?.kind !== 'add') throw new Error('Expected two results');
    expect(placed.elements[0]).toMatchObject({ x: old.elements[0]?.x, y: old.elements[0]?.y });
  });

  describe('a new version of accepted work', () => {
    const FRAME = rect(100, 100, 500, 300);

    beforeEach(() => {
      canvas.close();
      const oldPoem = { ...stroke('old-poem', rect(220, 180, 160, 60)), groupId: 'poem-g' };
      canvas = openScene(DOC, sceneOf(stroke('frame', FRAME), oldPoem));
    });

    async function answerWith(...order: Array<'erase' | 'write'>) {
      const run = runAssistant({ ...question, instruction: 'A better poem' });
      await requestArrives();
      const regions = requests[0]?.canvas.regions ?? [];
      const frame = regions.find((region) => region.rect.width > 300);
      const poem = regions.find((region) => region !== frame);
      const events = {
        erase: {
          type: 'proposal',
          proposal: { id: 'e1', kind: 'erase', regionIds: [poem?.id ?? ''] },
        },
        write: {
          type: 'proposal',
          proposal: {
            ...write.proposal,
            id: 'w1',
            anchor: { regionId: frame?.id },
            placement: 'inside',
          },
        },
      } satisfies Record<string, AgentEvent>;
      order.forEach((kind) => send(events[kind]));
      return async () => {
        send({ type: 'run.completed' });
        await run;
      };
    }

    it.each([
      ['erase', 'write'],
      ['write', 'erase'],
    ] as const)('is one replacement when the AI sends %s, then %s', async (...order) => {
      const finish = await answerWith(...order);
      await finish();
      expect(getSession(DOC).pending).toMatchObject([
        { id: 'w1', kind: 'replace', target: [{ id: 'old-poem' }] },
      ]);
      expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 1 });
    });

    it('coalesces write then erase into a pending replace even with auto-accept', async () => {
      useSettingsStore.setState({ autoAccept: true });
      const finish = await answerWith('write', 'erase');
      await finish();
      expect(canvas.store.getState().scene.order).toHaveLength(2);
      expect(getSession(DOC).pending).toMatchObject([
        { id: 'w1', kind: 'replace', target: [{ id: 'old-poem' }] },
      ]);
      expect(lastAnswer()).toMatchObject({ changeCount: 1 });
    });

    it('leaves a write alone that the user has rejected before the erase', async () => {
      const run = runAssistant({ ...question, instruction: 'A better poem' });
      await requestArrives();
      send({ type: 'proposal', proposal: { ...write.proposal, id: 'w1', anchor: {} } });
      await vi.waitFor(() => expect(lastAnswer().changeCount).toBe(1));
      rejectPending(DOC, 'w1');
      send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: ['ink-1'] } });
      send({ type: 'run.completed' });
      await run;
      expect(getSession(DOC).pending).toMatchObject([{ id: 'e1', kind: 'erase' }]);
    });
  });

  it.each([
    ['erase', 'write'],
    ['write', 'erase'],
  ] as const)(
    'never replaces work with something that belongs elsewhere: %s, then %s',
    async (...order) => {
      canvas.close();
      canvas = openScene(
        DOC,
        sceneOf(stroke('notes', rect(50, 50, 120, 30)), stroke('formula', rect(700, 600, 120, 30))),
      );
      const first = runAssistant({ ...question, instruction: 'Clean up the notes' });
      await requestArrives();
      const [notes, formula] = requests[0]?.canvas.regions ?? [];
      send({
        type: 'proposal',
        proposal: {
          id: 'clean',
          kind: 'replace',
          style: 'typed',
          regionIds: [notes?.id ?? ''],
          markdown: 'clean',
        },
      });
      send({ type: 'run.completed' });
      await first;

      const second = runAssistant({ ...question, instruction: 'Not that. Solve the formula' });
      await requestArrives(2);
      const clean = requests[1]?.canvas.regions.find((region) => region.pending);
      const events = {
        erase: {
          type: 'proposal',
          proposal: { id: 'e1', kind: 'erase', regionIds: [clean?.id ?? ''] },
        },
        write: {
          type: 'proposal',
          proposal: {
            ...write.proposal,
            id: 'w1',
            anchor: { regionId: formula?.id },
            placement: 'below',
          },
        },
      } satisfies Record<string, AgentEvent>;
      order.forEach((kind) => send(events[kind]));
      send({ type: 'run.completed' });
      await second;

      expect(getSession(DOC).pending).toMatchObject([{ id: 'w1', kind: 'add' }]);
    },
  );

  it('keeps an unrelated erase and write in the same run as two separate changes', async () => {
    canvas.close();
    const topLeft = stroke('s1', rect(50, 50, 120, 30));
    const bottomRight = stroke('s2', rect(700, 600, 120, 30));
    canvas = openScene(DOC, sceneOf(topLeft, bottomRight));

    const run = runAssistant({
      ...question,
      instruction: 'Erase top-left and answer bottom-right',
    });
    await requestArrives();
    const [r1, r2] = requests[0]?.canvas.regions ?? [];
    send({
      type: 'proposal',
      proposal: { id: 'e1', kind: 'erase', regionIds: [r1?.id ?? 'ink-1'] },
    });
    send({
      type: 'proposal',
      proposal: {
        id: 'w1',
        kind: 'write',
        style: 'typed',
        markdown: 'Answer',
        anchor: { regionId: r2?.id ?? 'ink-2' },
        placement: 'below',
        width: 'medium',
      },
    });
    send({ type: 'run.completed' });
    await run;

    expect(getSession(DOC).pending.map((p) => p.kind)).toEqual(['erase', 'add']);
    expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 2 });
  });

  it.each([false, true])(
    'places write(side=below) followed by erase at the erased area with auto-accept %s',
    async (autoAccept) => {
      useSettingsStore.setState({ autoAccept });
      const run = runAssistant({ ...question, instruction: 'Rewrite this neatly' });
      await requestArrives();
      send({
        type: 'proposal',
        proposal: {
          ...write.proposal,
          id: 'w1',
          anchor: { regionId: 'ink-1' },
          placement: 'below',
        },
      });
      send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: ['ink-1'] } });
      send({ type: 'run.completed' });
      await run;

      expect(canvas.store.getState().scene.order).toHaveLength(1);
      const pending = getSession(DOC).pending;
      expect(pending).toMatchObject([{ id: 'w1', kind: 'replace', target: [{ id: 'line' }] }]);
      const [first] = pending;
      if (first?.kind !== 'replace') throw new Error('Expected replace');
      expect(first.elements[0]).toMatchObject({ x: LINE.x, y: LINE.y });
      expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 1 });
    },
  );

  it.each([false, true])(
    'coalesces multiple writes(side=below) followed by erase cleanly into the erased area with auto-accept %s',
    async (autoAccept) => {
      useSettingsStore.setState({ autoAccept });
      canvas.close();
      const tall = rect(100, 100, 200, 300);
      canvas = openScene(DOC, sceneOf(stroke('work', tall)));

      const run = runAssistant({ ...question, instruction: 'Organize these steps' });
      await requestArrives();
      send({
        type: 'proposal',
        proposal: {
          ...write.proposal,
          id: 'w1',
          markdown: 'Step 1',
          anchor: { regionId: 'ink-1' },
          placement: 'below',
        },
      });
      send({
        type: 'proposal',
        proposal: {
          ...write.proposal,
          id: 'w2',
          markdown: 'Step 2',
          anchor: { regionId: 'ink-1' },
          placement: 'below',
        },
      });
      send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: ['ink-1'] } });
      send({ type: 'run.completed' });
      await run;

      expect(canvas.store.getState().scene.order).toHaveLength(1);
      const pending = getSession(DOC).pending;
      expect(pending).toMatchObject([
        { id: 'w1', kind: 'replace', target: [{ id: 'work' }] },
        { id: 'w2', kind: 'add' },
      ]);
      const [first, second] = pending;
      if (first?.kind !== 'replace' || second?.kind !== 'add') {
        throw new Error('Expected replace and add');
      }
      const firstEl = first.elements[0]!;
      const secondEl = second.elements[0]!;
      expect(firstEl).toMatchObject({ x: tall.x, y: tall.y });
      expect(secondEl.x).toBe(tall.x);
      expect(secondEl.y).toBeGreaterThan(firstEl.y + firstEl.height);
      expect(secondEl.y + secondEl.height).toBeLessThanOrEqual(tall.y + tall.height);
    },
  );

  it('stacks multiple writes cleanly inside the erased area when erase arrives first', async () => {
    useSettingsStore.setState({ autoAccept: true });
    canvas.close();
    const tall = rect(100, 100, 200, 300);
    canvas = openScene(DOC, sceneOf(stroke('work', tall)));

    const run = runAssistant({ ...question, instruction: 'Organize these steps' });
    await requestArrives();
    send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: ['ink-1'] } });
    send({
      type: 'proposal',
      proposal: {
        ...write.proposal,
        id: 'w1',
        markdown: 'Step 1',
        anchor: { regionId: 'ink-1' },
        placement: 'below',
      },
    });
    send({
      type: 'proposal',
      proposal: {
        ...write.proposal,
        id: 'w2',
        markdown: 'Step 2',
        anchor: { regionId: 'ink-1' },
        placement: 'below',
      },
    });
    send({ type: 'run.completed' });
    await run;

    expect(canvas.store.getState().scene.order).toHaveLength(1);
    const pending = getSession(DOC).pending;
    expect(pending).toMatchObject([
      { id: 'w1', kind: 'replace', target: [{ id: 'work' }] },
      { id: 'w2', kind: 'add' },
    ]);
    const [first, second] = pending;
    if (first?.kind !== 'replace' || second?.kind !== 'add') {
      throw new Error('Expected replace and add');
    }
    const firstEl = first.elements[0]!;
    const secondEl = second.elements[0]!;
    expect(firstEl).toMatchObject({ x: tall.x, y: tall.y });
    expect(secondEl.x).toBe(tall.x);
    expect(secondEl.y).toBeGreaterThan(firstEl.y + firstEl.height);
    expect(secondEl.y + secondEl.height).toBeLessThanOrEqual(tall.y + tall.height);
  });

  it('merges consecutive nearby erases and a following write into one in-place replace', async () => {
    canvas.close();
    const firstPart = stroke('part-1', rect(100, 100, 180, 60));
    const secondPart = stroke('part-2', rect(100, 180, 180, 60));
    canvas = openScene(DOC, sceneOf(firstPart, secondPart));

    const run = runAssistant({ ...question, instruction: 'Reorganize both parts' });
    await requestArrives();
    const [r1, r2] = requests[0]?.canvas.regions ?? [];
    send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: [r1?.id ?? ''] } });
    send({ type: 'proposal', proposal: { id: 'e2', kind: 'erase', regionIds: [r2?.id ?? ''] } });
    send({
      type: 'proposal',
      proposal: {
        ...write.proposal,
        id: 'w1',
        anchor: { regionId: r1?.id ?? '' },
        placement: 'below',
      },
    });
    send({ type: 'run.completed' });
    await run;

    const pending = getSession(DOC).pending;
    expect(pending).toHaveLength(1);
    const [only] = pending;
    if (only?.kind !== 'replace') throw new Error('Expected single replace');
    expect(only.target.map(({ id }) => id).toSorted()).toEqual(['part-1', 'part-2']);
    expect(only.elements[0]).toMatchObject({ x: 100, y: 100 });
  });

  it('coalesces erase plus write anchored to the enclosing section into one in-place replace', async () => {
    canvas.close();
    const left = stroke('s-left', rect(100, 100, 180, 60));
    const right = stroke('s-right', rect(100, 200, 180, 60));
    canvas = openScene(DOC, sceneOf(left, right));

    const run = runAssistant({ ...question, instruction: 'Rewrite section in place' });
    await requestArrives();
    const regions = requests[0]?.canvas.regions ?? [];
    const section = requests[0]?.canvas.sections?.[0];
    send({
      type: 'proposal',
      proposal: { id: 'e1', kind: 'erase', regionIds: regions.map(({ id }) => id) },
    });
    send({
      type: 'proposal',
      proposal: {
        ...write.proposal,
        id: 'w1',
        anchor: { regionId: section?.id ?? 'section-1' },
        placement: 'below',
      },
    });
    send({ type: 'run.completed' });
    await run;

    const pending = getSession(DOC).pending;
    expect(pending).toHaveLength(1);
    const [only] = pending;
    if (only?.kind !== 'replace') throw new Error('Expected single replace');
    expect(only.target.map(({ id }) => id).toSorted()).toEqual(['s-left', 's-right']);
    expect(only.elements[0]).toMatchObject({ x: 100, y: 100 });
  });

  it('keeps huge handwriting height when coalescing erase and write beside tiny notes', async () => {
    canvas.close();
    const bigStrokes = Array.from({ length: 8 }, (_, i) => ({
      ...stroke(`big-${i}`, rect(100 + i * 70, 100, 50, 125)),
      size: 6,
      points: [0, 0, 0.5, 25, 125, 0.5, 50, 0, 0.5],
    }));
    const tinyStrokes = Array.from({ length: 30 }, (_, i) => ({
      ...stroke(`tiny-${i}`, rect(900 + (i % 10) * 28, 100 + Math.floor(i / 10) * 32, 14, 22)),
      size: 2,
      points: [0, 0, 0.5, 7, 22, 0.5, 14, 0, 0.5],
    }));
    canvas = openScene(DOC, sceneOf(...bigStrokes, ...tinyStrokes), rect(0, 0, 1800, 1000));

    const run = runAssistant({ ...question, instruction: 'Rewrite big work' });
    await requestArrives();
    const bigRegion = requests[0]?.canvas.regions.find((r) => r.rect.x < 500);
    if (!bigRegion) throw new Error('Expected big region');
    send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: [bigRegion.id] } });
    send({
      type: 'proposal',
      proposal: {
        id: 'w1',
        kind: 'write',
        style: 'handwriting',
        markdown: 'Ok',
        anchor: { regionId: bigRegion.id },
        placement: 'below',
        width: 'medium',
      },
    });
    send({ type: 'run.completed' });
    await run;

    const pending = getSession(DOC).pending;
    expect(pending).toHaveLength(1);
    const [only] = pending;
    if (only?.kind !== 'replace') throw new Error('Expected replace');
    expect(only.letterHeight!).toBeGreaterThan(80);
  });

  it('keeps an unrelated write elsewhere separate even when write arrives before erase', async () => {
    canvas.close();
    const topLeft = stroke('s1', rect(50, 50, 120, 30));
    const bottomRight = stroke('s2', rect(700, 600, 120, 30));
    canvas = openScene(DOC, sceneOf(topLeft, bottomRight));

    const run = runAssistant({
      ...question,
      instruction: 'Answer bottom-right and erase top-left',
    });
    await requestArrives();
    const [r1, r2] = requests[0]?.canvas.regions ?? [];
    send({
      type: 'proposal',
      proposal: {
        id: 'w1',
        kind: 'write',
        style: 'typed',
        markdown: 'Answer',
        anchor: { regionId: r2?.id ?? 'ink-2' },
        placement: 'below',
        width: 'medium',
      },
    });
    send({
      type: 'proposal',
      proposal: { id: 'e1', kind: 'erase', regionIds: [r1?.id ?? 'ink-1'] },
    });
    send({ type: 'run.completed' });
    await run;

    expect(getSession(DOC).pending.map((p) => p.kind)).toEqual(['add', 'erase']);
    expect(lastAnswer()).toMatchObject({ status: 'done', changeCount: 2 });
  });

  it('asks again in place of a failed answer', async () => {
    const run = runAssistant({ ...question, mode: 'ask' });
    await requestArrives();
    send({ type: 'run.failed', error: { code: 'rate_limited', message: 'Busy.' } });
    await run;
    expect(lastAnswer()).toMatchObject({ status: 'failed', failure: { code: 'rate_limited' } });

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

it('shows a remark about the changes when the panel is closed', async () => {
  const run = runAssistant(question);
  await requestArrives();
  send(write);
  send({ type: 'message.delta', text: 'Your third line is wrong. I kept it.' });
  send({ type: 'run.completed' });
  await run;
  const messages = useToastStore.getState().toasts.map(({ message }) => message);
  expect(messages).toEqual(['Your third line is wrong. I kept it.']);
});

describe('new documents', () => {
  const sections = [{ markdown: 'All subsets' }];
  const propose = {
    type: 'proposal',
    proposal: { id: 'd1', kind: 'document', style: 'typed', title: 'Summary', sections },
  } satisfies AgentEvent;
  const create = vi.fn<CreateDocument>();

  async function finishRun() {
    const run = runAssistant(question);
    await requestArrives();
    send(propose);
    send({ type: 'run.completed' });
    await run;
  }

  beforeEach(() => {
    create.mockReset().mockResolvedValue(true);
    setDocumentCreator(create);
  });

  it('wait for the user, who hears about them when the panel is closed', async () => {
    const listener = vi.fn();
    const stop = onChangePlaced(listener);
    await finishRun();
    stop();
    expect(create).not.toHaveBeenCalled();

    expect(listener).not.toHaveBeenCalled();
    expect(lastAnswer()).toMatchObject({ changeCount: 0, documentCount: 1 });

    const [toast] = useToastStore.getState().toasts;
    expect(toast?.message).toBe('New draft: “Summary”');
    toast?.action?.onClick();
    await vi.waitFor(() => expect(getSession(DOC).pending).toEqual([]));
    expect(create).toHaveBeenCalledWith(
      { style: 'typed', title: 'Summary', sections },
      { documentId: DOC, isAutomatic: false },
    );
  });

  it('are created right away with auto-accept', async () => {
    useSettingsStore.setState({ autoAccept: true });
    await finishRun();
    expect(create.mock.calls[0]?.[1]).toEqual({ documentId: DOC, isAutomatic: true });
    await vi.waitFor(() => expect(getSession(DOC).pending).toEqual([]));

    expect(useToastStore.getState().toasts).toEqual([]);
  });
});

describe('onChangePlaced', () => {
  it.each([false, true])('reports each change once with auto-accept %s', async (autoAccept) => {
    useSettingsStore.setState({ autoAccept });
    const listener = vi.fn();
    const stop = onChangePlaced(listener);
    const run = runAssistant(question);
    await requestArrives();
    send(write);
    send({ type: 'run.completed' });
    await run;
    stop();
    expect(listener.mock.calls).toEqual([[DOC]]);
  });
});

describe('forgetDocument', () => {
  it('ends the run, takes the ghosts away and says nothing more', async () => {
    const run = runAssistant(question);
    await requestArrives();
    send(write);
    await vi.waitFor(() => expect(lastAnswer().changeCount).toBe(1));
    const { signal } = vi.mocked(fetch).mock.calls.at(-1)?.[1] ?? {};

    forgetDocument(DOC);
    await run;
    expect(signal?.aborted).toBe(true);
    expect(canvas.store.getState().preview).toEqual([]);
    expect(canvas.revealed).toEqual([]);
    expect(useAssistantStore.getState().sessions).toEqual({});
    expect(useToastStore.getState().toasts).toEqual([]);
  });
});

describe('results outside the view', () => {
  async function finishRun(viewport = rect(100, 100, 210, 40)) {
    canvas.close();
    canvas = openScene(DOC, canvas.store.getState().scene, viewport);
    const run = runAssistant(question);
    await requestArrives();
    return async (...proposals: AgentEvent[]) => {
      proposals.forEach(send);
      send({ type: 'run.completed' });
      await run;
    };
  }

  it('are brought into view for a user who waits', async () => {
    const finish = await finishRun();
    await finish(write);
    expect(canvas.revealed).toHaveLength(1);
  });

  it('are shown together with the work they belong to, in one movement', async () => {
    const finish = await finishRun(rect(90, 90, 300, 200));
    await finish(write, { ...write, proposal: { ...write.proposal, id: 'p2' } });
    const [first, second] = getSession(DOC).pending.map((change) =>
      change.kind === 'add' ? change.elements[0] : null,
    );
    const [view, ...more] = canvas.revealed;
    if (!view || !first || !second) throw new Error('Expected two results in one view');
    expect(more).toEqual([]);
    for (const area of [LINE, first, second]) expect(rectContainsRect(view, area)).toBe(true);
  });

  it('do not move the paper away under the pen', async () => {
    const finish = await finishRun();
    window.dispatchEvent(new Event('pointerdown'));
    await finish(write);
    expect(canvas.revealed).toHaveLength(0);
  });
});

describe('erase followed by move_regions', () => {
  it('keeps the pending erase and moves AI writing into the erased user area at full size', async () => {
    canvas.close();
    const userWork = stroke('user-sol', rect(120, 140, 140, 80));
    const aiWork = {
      ...stroke('ai-sol', rect(500, 420, 240, 120)),
      author: 'ai' as const,
      groupId: 'ai-g',
      sourceText: '$x = -t$',
    };
    canvas = openScene(DOC, sceneOf(userWork, aiWork), rect(0, 0, 1000, 800));
    const run = runAssistant({
      ...question,
      instruction: 'Delete mine and move yours in its place',
    });
    await requestArrives();
    const sentRegions = requests[0]?.canvas.regions ?? [];
    const userRegion = sentRegions.find((r) => r.author === 'user');
    const aiRegion = sentRegions.find((r) => r.author === 'ai');
    expect(userRegion?.id).toBe('ink-1');
    expect(aiRegion?.id).toBe('ai-1');
    expect(aiRegion?.content).toBe('$x = -t$');

    send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: ['ink-1'] } });
    send({
      type: 'proposal',
      proposal: {
        id: 'm1',
        kind: 'move',
        regionIds: ['ai-1'],
        anchor: { regionId: 'ink-1' },
        placement: 'inside',
      },
    });
    send({ type: 'run.completed' });
    await run;

    const pending = getSession(DOC).pending;
    expect(pending.map((p) => ({ id: p.id, kind: p.kind }))).toEqual([
      { id: 'e1', kind: 'erase' },
      { id: 'm1', kind: 'move' },
    ]);
    const move = pending.find((p) => p.kind === 'move');
    if (move?.kind !== 'move') throw new Error('Expected move proposal');
    expect(move.elements[0]).toMatchObject({ x: 120, y: 140, width: 240, height: 120 });
  });

  it('keeps overlay sketch proposals immune to erase coalescing in ProposalPlacer', async () => {
    const run = runAssistant({ ...question, instruction: 'Annotate and erase' });
    await requestArrives();
    send({ type: 'proposal', proposal: { id: 'e1', kind: 'erase', regionIds: ['ink-1'] } });
    send({
      type: 'proposal',
      proposal: {
        id: 'ov1',
        kind: 'sketch',
        style: 'typed',
        anchor: { regionId: 'ink-1' },
        placement: 'overlay',
        sketch: {
          width: 200,
          height: 200,
          coordinateSpace: 'image',
          items: [{ kind: 'line', x1: 10, y1: 10, x2: 100, y2: 10, color: 'red' }],
        },
      },
    });
    send({ type: 'run.completed' });
    await run;

    expect(getSession(DOC).pending.map((p) => ({ id: p.id, kind: p.kind }))).toEqual([
      { id: 'e1', kind: 'erase' },
      { id: 'ov1', kind: 'add' },
    ]);
  });

  it('strips grid edge arrays for backends below protocol v7 and keeps them for v7+', async () => {
    const sketch = drawSketch(
      {
        width: 300,
        height: 300,
        items: [{ kind: 'grid', rows: 3, cols: 3, outerBorder: true }],
      },
      { color: 'ink.default', size: 2.5, letterHeight: 22 },
      { width: 300, height: 300 },
    );
    const board = sketch.strokes.map((s) => ({
      ...s,
      x: s.x + 100,
      y: s.y + 100,
      author: 'ai' as const,
      groupId: 'board-group',
    }));
    canvas.close();
    canvas = openScene(DOC, sceneOf(...board), rect(0, 0, 1000, 800));

    useModelStore.setState({ protocolVersion: 6 });
    const oldRun = runAssistant({ ...question, instruction: 'Play move' });
    await requestArrives(1);
    send({ type: 'run.completed' });
    await oldRun;
    expect(requests[0]?.canvas.regions[0]?.grid).toEqual({ rows: 3, cols: 3 });

    useModelStore.setState({ protocolVersion: 7 });
    const newRun = runAssistant({ ...question, instruction: 'Play move' });
    await requestArrives(2);
    send({ type: 'run.completed' });
    await newRun;
    expect(requests[1]?.canvas.regions[0]?.grid?.colEdges).toHaveLength(4);
    expect(requests[1]?.canvas.regions[0]?.grid?.rowEdges).toHaveLength(4);
    useModelStore.setState({ protocolVersion: 3 });
  });
});
