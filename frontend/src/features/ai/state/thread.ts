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

export interface MadeChange {
  id: string;
  what: string;
}

export type Outcome = { status: 'done' | 'stopped' } | { status: 'failed'; failure: Failure };

export type AssistantMessage = ({ status: 'running' } | Outcome) & {
  role: 'assistant';
  id: string;
  createdAt: string;
  text: string;
  activities: Activity[];

  changeCount: number;

  documentCount: number;

  changes: MadeChange[];

  request?: { mode: AgentMode; model: string };

  model?: ModelRef;
};

export type ThreadMessage = UserMessage | AssistantMessage;

export const FIRST_THREAD_ID = 'first';

const MAX_HISTORY_TURNS = 20;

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

        text: answer.text && event.status === 'running' ? endParagraph(answer.text) : answer.text,
      };
    case 'notes.requested':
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

export function toStoredThread(thread: readonly ThreadMessage[]): StoredChatMessage[] {
  return thread.flatMap((message, index) => {
    const answer = message.role === 'user' ? thread[index + 1] : message;
    if (answer?.role !== 'assistant' || !isWorthKeeping(answer)) return [];
    const { id, role, text, createdAt } = message;
    return [{ id, role, text, createdAt }];
  });
}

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
