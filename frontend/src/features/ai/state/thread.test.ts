import { describe, expect, it } from 'vitest';
import type { AgentEvent, ChangeState } from '../protocol';
import {
  applyEvent,
  finishAnswer,
  mergeThreads,
  newExchange,
  noteChange,
  toHistory,
  toStoredThread,
  type AssistantMessage,
  type ThreadMessage,
} from './thread';

function exchange(question: string, finish: (answer: AssistantMessage) => AssistantMessage) {
  const [asked, answer] = newExchange(question, { mode: 'agent', model: 'auto' });
  return [asked, finish(answer)] as const;
}

function play(events: AgentEvent[]): AssistantMessage {
  const [, answer] = newExchange('q', { mode: 'agent', model: 'auto' });
  return events.reduce(applyEvent, answer);
}

describe('applyEvent', () => {
  it('updates activity rows by id', () => {
    const { activities } = play([
      { type: 'activity', id: 'a', status: 'running', label: 'Computing' },
      { type: 'activity', id: 'b', status: 'running', label: 'Writing' },
      { type: 'activity', id: 'a', status: 'done', label: 'Computed 2^4', detail: '2**4' },
    ]);
    expect(activities.map(({ id, status }) => [id, status])).toEqual([
      ['a', 'done'],
      ['b', 'running'],
    ]);
  });

  it('joins streamed text and starts a new paragraph after a tool call', () => {
    const { text } = play([
      { type: 'message.delta', text: 'Let me ' },
      { type: 'message.delta', text: 'check.' },
      { type: 'activity', id: 'a', status: 'running', label: 'Computing' },
      { type: 'activity', id: 'a', status: 'done', label: 'Computed' },
      { type: 'message.delta', text: 'It holds.' },
      { type: 'run.completed' },
    ]);
    expect(text).toBe('Let me check.\n\nIt holds.');
  });

  it('ends a failed run with its error and without rows that never finished', () => {
    const answer = play([
      { type: 'activity', id: 'a', status: 'running', label: 'Computing' },
      { type: 'run.failed', error: { code: 'no_credit', message: 'No credit.' } },
    ]);
    expect(answer).toMatchObject({
      status: 'failed',
      failure: { code: 'no_credit' },
      activities: [],
    });
  });
});

describe('saving a thread', () => {
  const answered = exchange('one', (a) => finishAnswer({ ...a, text: 'yes' }, { status: 'done' }));
  const onCanvas = exchange('two', (a) =>
    finishAnswer({ ...a, changeCount: 1 }, { status: 'done' }),
  );
  const failed = exchange('three', (a) =>
    finishAnswer(a, { status: 'failed', failure: { code: 'no_answer', message: 'No answer.' } }),
  );
  const stoppedHalfway = exchange('four', (a) =>
    finishAnswer({ ...a, text: 'well' }, { status: 'stopped' }),
  );
  const running = exchange('five', (a) => a);
  const thread = [...answered, ...onCanvas, ...failed, ...stoppedHalfway, ...running];

  it('leaves out questions that got no answer', () => {
    expect(toHistory(thread)).toEqual([
      { role: 'user', text: 'one' },
      { role: 'assistant', text: 'yes' },
      { role: 'user', text: 'two' },
      { role: 'assistant', text: '' },
      { role: 'user', text: 'four' },
      { role: 'assistant', text: 'well' },
    ]);
  });

  it('tells the AI what an answer did on the canvas, and what became of it', () => {
    const [q, a] = newExchange('In the box, please', { mode: 'agent', model: 'auto' });
    const answer = ['one', 'two', 'gone'].reduce(
      (current, id) => noteChange(current, { id, what: `wrote ${id}` }),
      a,
    );
    const done = finishAnswer({ ...answer, changeCount: 2 }, { status: 'done' });
    const states: Record<string, ChangeState> = { one: 'replaced', two: 'pending' };

    expect(toHistory([q, done], (id) => states[id])).toEqual([
      { role: 'user', text: 'In the box, please' },
      {
        role: 'assistant',
        text: '',
        changes: [
          { what: 'wrote one', state: 'replaced' },
          { what: 'wrote two', state: 'pending' },
        ],
      },
    ]);
    // Older servers refuse what they do not know.
    expect(toHistory([q, done])).toEqual([
      { role: 'user', text: 'In the box, please' },
      { role: 'assistant', text: '' },
    ]);
  });

  it('survives saving and loading', () => {
    const stored = toStoredThread(thread);
    expect(toStoredThread(mergeThreads([], stored))).toEqual(stored);
  });

  it('keeps a newer answer from memory when an older version is loaded', () => {
    const later = (message: ThreadMessage) => ({ ...message, createdAt: '2999-01-01T00:00:00Z' });
    const inMemory = [...answered, ...onCanvas.map(later)];
    const merged = mergeThreads(inMemory, toStoredThread(answered));
    expect(merged).toEqual(inMemory);
  });
});
