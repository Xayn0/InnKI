/**
 * A conversation with the assistant about a document, and the pure functions that change it.
 *
 * Only the text of finished exchanges is saved with the document. Activity rows, errors and the
 * like are interesting while a run is fresh and live in memory.
 */
import { nanoid } from 'nanoid';
import type { StoredChatMessage } from '@/services/persistence/types';
import { assertNever } from '@/shared/lib/assert';
import { truncate } from '@/shared/lib/truncate';
import type { Failure } from '../api/AssistantError';
import {
  LIMITS,
  type AgentEvent,
  type AgentMode,
  type ChangeState,
  type ChatTurn,
  type ModelRef,
} from '../protocol';

export interface Activity {
  id: string;
  status: 'running' | 'done' | 'error';
  label: string;
  detail?: string;
}

export interface UserMessage {
  role: 'user';
  id: string;
  createdAt: string;
  text: string;
}

/** Something that an answer proposed, in words. */
export interface MadeChange {
  /** The id of the proposal. */
  id: string;
  what: string;
}

/** How an answer ended. */
export type Outcome = { status: 'done' | 'stopped' } | { status: 'failed'; failure: Failure };

export type AssistantMessage = ({ status: 'running' } | Outcome) & {
  role: 'assistant';
  id: string;
  createdAt: string;
  text: string;
  activities: Activity[];
  /** How many changes this answer proposed for the canvas. */
  changeCount: number;
  /** How many new documents it proposed. */
  documentCount: number;
  /** All of its proposals, for the AI to remember. Unknown for answers loaded from a saved document. */
  changes: MadeChange[];
  /** What the user asked for. Unknown for answers loaded from a saved document. */
  request?: { mode: AgentMode; model: string };
  /** The model that answered, which can differ from the requested one. */
  model?: ModelRef;
};

export type ThreadMessage = UserMessage | AssistantMessage;

/**
 * The first conversation about a document. Its messages are saved without an id, as they were when a
 * document had only one conversation.
 */
export const FIRST_THREAD_ID = 'first';

/** The part of the thread that the model gets to see again. */
const MAX_HISTORY_TURNS = 20;

/** A question and the answer to it, which is still empty. */
export function newExchange(
  instruction: string,
  request: { mode: AgentMode; model: string },
): [UserMessage, AssistantMessage] {
  const createdAt = new Date().toISOString();
  return [
    { role: 'user', id: nanoid(), createdAt, text: instruction },
    {
      role: 'assistant',
      id: nanoid(),
      createdAt,
      text: '',
      status: 'running',
      activities: [],
      changeCount: 0,
      documentCount: 0,
      changes: [],
      request,
    },
  ];
}

/** The answer being written, if any. A run always belongs to the last message. */
export function runningAnswer(thread: readonly ThreadMessage[]): AssistantMessage | null {
  const last = thread.at(-1);
  return last?.role === 'assistant' && last.status === 'running' ? last : null;
}

export function updateAnswer(
  thread: readonly ThreadMessage[],
  answerId: string,
  change: (answer: AssistantMessage) => AssistantMessage,
): ThreadMessage[] {
  return thread.map((message) =>
    message.role === 'assistant' && message.id === answerId ? change(message) : message,
  );
}

/** Applies one event of the run. Proposals are handled by the run itself. */
export function applyEvent(answer: AssistantMessage, event: AgentEvent): AssistantMessage {
  switch (event.type) {
    case 'run.started':
      return { ...answer, model: event.model };
    case 'message.delta':
      return { ...answer, text: answer.text + event.text };
    case 'activity':
      return {
        ...answer,
        activities: upsertActivity(answer.activities, event),
        // Text after a tool call is a new thought, not the rest of the previous sentence.
        text: answer.text && event.status === 'running' ? endParagraph(answer.text) : answer.text,
      };
    case 'notes.requested':
      // The answer starts anew with the notes. What was still running, such as asking for them, is over.
      return { ...answer, text: '', activities: finishedActivities(answer) };
    case 'run.completed':
      return finishAnswer(answer, { status: 'done' });
    case 'run.failed':
      return finishAnswer(answer, { status: 'failed', failure: event.error });
    case 'proposal':
      return answer;
    default:
      return assertNever(event);
  }
}

/** Where a proposal had an effect: on the canvas, or as a new document. */
export type ProposalEffect = 'canvas' | 'document';

export function countProposal(answer: AssistantMessage, effect: ProposalEffect): AssistantMessage {
  return effect === 'document'
    ? { ...answer, documentCount: answer.documentCount + 1 }
    : { ...answer, changeCount: answer.changeCount + 1 };
}

export function noteChange(answer: AssistantMessage, { id, what }: MadeChange): AssistantMessage {
  const change = { id, what: truncate(what, LIMITS.changeText) };
  return { ...answer, changes: [...answer.changes, change] };
}

export function finishAnswer(answer: AssistantMessage, outcome: Outcome): AssistantMessage {
  return {
    ...answer,
    ...outcome,
    text: answer.text.trim(),
    activities: finishedActivities(answer),
  };
}

/** Rows that were still running when a run ended did not complete. */
function finishedActivities({ activities }: AssistantMessage): Activity[] {
  return activities.filter(({ status }) => status !== 'running');
}

function upsertActivity(
  activities: readonly Activity[],
  { id, status, label, detail }: Activity,
): Activity[] {
  const next = { id, status, label, detail };
  const exists = activities.some((activity) => activity.id === id);
  return exists
    ? activities.map((activity) => (activity.id === id ? next : activity))
    : [...activities, next];
}

function endParagraph(text: string): string {
  return `${text.trimEnd()}\n\n`;
}

/* ----------------------------------- Saving and history --------------------------------------- */

/**
 * The exchanges worth keeping: a question whose answer failed or was stopped before it said or did
 * anything is left out, or the model would later take it for an open request.
 */
export function toStoredThread(thread: readonly ThreadMessage[]): StoredChatMessage[] {
  return thread.flatMap((message, index) => {
    const answer = message.role === 'user' ? thread[index + 1] : message;
    if (answer?.role !== 'assistant' || !isWorthKeeping(answer)) return [];
    const { id, role, text, createdAt } = message;
    return [{ id, role, text, createdAt }];
  });
}

/**
 * What the model gets to see again. With `stateOf`, which knows what became of a change, it also hears
 * what it did on the canvas.
 */
export function toHistory(
  thread: readonly ThreadMessage[],
  stateOf?: (changeId: string) => ChangeState | undefined,
): ChatTurn[] {
  const made = new Map(
    thread.map((message) => [message.id, message.role === 'assistant' ? message.changes : []]),
  );
  return toStoredThread(thread)
    .slice(-MAX_HISTORY_TURNS)
    .map(({ id, role, text }) => {
      const turn = { role, text: truncate(text, LIMITS.turnText) };
      const changes = (made.get(id) ?? []).flatMap(({ id: changeId, what }) => {
        const state = stateOf?.(changeId);
        return state ? [{ what, state }] : [];
      });
      return changes.length > 0
        ? { ...turn, changes: changes.slice(-LIMITS.changesPerTurn) }
        : turn;
    });
}

/** The last question while it has no answer that is worth keeping, or null. */
export function unansweredQuestion(thread: readonly ThreadMessage[]): string | null {
  const question = thread.at(-2);
  const answer = thread.at(-1);
  if (question?.role !== 'user' || answer?.role !== 'assistant') return null;
  return isWorthKeeping(answer) ? null : question.text;
}

function isWorthKeeping(answer: AssistantMessage): boolean {
  const { status, text, changeCount, documentCount } = answer;
  const hasSubstance = text !== '' || changeCount > 0 || documentCount > 0;
  return status === 'done' || (status !== 'running' && hasSubstance);
}

/**
 * Combines a loaded thread with the one in memory. An answer that arrived after the document was
 * closed exists only in memory, and must survive reopening the document.
 */
export function mergeThreads(
  current: readonly ThreadMessage[],
  stored: readonly StoredChatMessage[],
): ThreadMessage[] {
  const known = new Map(current.map((message) => [message.id, message]));
  const storedIds = new Set(stored.map(({ id }) => id));
  const lastStored = stored.at(-1)?.createdAt ?? '';
  return [
    ...stored.map((message) => known.get(message.id) ?? fromStored(message)),
    ...current.filter(({ id, createdAt }) => !storedIds.has(id) && createdAt > lastStored),
  ];
}

function fromStored({ id, role, text, createdAt }: StoredChatMessage): ThreadMessage {
  if (role === 'user') return { role, id, createdAt, text };
  return {
    role,
    id,
    createdAt,
    text,
    status: 'done',
    activities: [],
    changeCount: 0,
    documentCount: 0,
    changes: [],
  };
}
