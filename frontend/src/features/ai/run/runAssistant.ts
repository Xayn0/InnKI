/**
 * One question to the assistant, from the snapshot to the last event. A run belongs to a document,
 * not to a component: it goes on while the panel is closed or another tab is in front.
 */
import { getCanvas } from '@/features/canvas';
import { AssistantError, toFailure } from '../api/AssistantError';
import { streamAgentRun } from '../api/streamAgentRun';
import { buildRunContext } from '../context/buildRunContext';
import { PROTOCOL_VERSION, type AgentMode, type AgentRunRequest } from '../protocol';
import { dropSession, getSession, isRunning, updateSession } from '../state/assistantStore';
import { useConnectionStore } from '../state/connectionStore';
import { useSettingsStore } from '../state/settingsStore';
import {
  applyEvent,
  countProposal,
  finishAnswer,
  newExchange,
  toHistory,
  updateAnswer,
  type AssistantMessage,
} from '../state/thread';
import { InputWatch } from './InputWatch';
import { rejectPending } from './pendingChanges';
import { ProposalPlacer } from './ProposalPlacer';
import { announceAnswer } from './showResult';

export interface Question {
  documentId: string;
  documentTitle: string;
  instruction: string;
  /** Defaults to the mode chosen in the panel. */
  mode?: AgentMode;
}

const controllers = new Map<string, AbortController>();

/** Asks a question. Outcomes, errors included, end up in the document's thread. */
export async function runAssistant(question: Question): Promise<void> {
  const { documentId, documentTitle, instruction } = question;
  if (isRunning(documentId)) return;

  const settings = useSettingsStore.getState();
  const asked = { mode: question.mode ?? settings.mode, model: settings.model };
  const { thread } = getSession(documentId);
  const [userMessage, answer] = newExchange(instruction, asked);
  updateSession(documentId, { thread: [...thread, userMessage, answer] });
  /** The answer as it is now. Null once the user has started over or deleted the document. */
  const findAnswer = () =>
    getSession(documentId).thread.find(
      (message): message is AssistantMessage => message.id === answer.id,
    ) ?? null;
  const change = (apply: (current: AssistantMessage) => AssistantMessage) => {
    if (!findAnswer()) return;
    const current = getSession(documentId).thread;
    updateSession(documentId, { thread: updateAnswer(current, answer.id, apply) });
  };

  const controller = new AbortController();
  const { signal } = controller;
  controllers.set(documentId, controller);
  const input = new InputWatch();
  let placer: ProposalPlacer | null = null;
  try {
    const canvas = getCanvas(documentId);
    if (!canvas) throw new AssistantError('no_canvas', 'Open the document and ask again.');
    const context = await buildRunContext(canvas, documentTitle, signal);
    signal.throwIfAborted();

    placer = new ProposalPlacer(canvas, context, input);
    const request: AgentRunRequest = {
      ...asked,
      version: PROTOCOL_VERSION,
      instruction,
      history: toHistory(thread),
      canvas: context.canvas,
    };
    const ownKey = useConnectionStore.getState().tabKey;
    for await (const event of streamAgentRun(request, { signal, ownKey })) {
      if (event.type === 'proposal') {
        const placed = await placer.place(event.proposal, signal);
        if (placed) change((current) => countProposal(current, placed));
      } else {
        change((current) => applyEvent(current, event));
      }
      signal.throwIfAborted();
    }
  } catch (error) {
    change((current) =>
      signal.aborted
        ? finishAnswer(current, { status: 'stopped' })
        : finishAnswer(current, { status: 'failed', failure: toFailure(error) }),
    );
  } finally {
    input.stop();
    // After "New conversation", another run may already have taken over.
    if (controllers.get(documentId) === controller) controllers.delete(documentId);
  }

  const finished = findAnswer();
  if (!finished) return;
  placer?.showResults();
  announceAnswer(documentId, documentTitle, finished);
}

export function stopAssistant(documentId: string): void {
  controllers.get(documentId)?.abort();
}

/** Ends everything about a document that is deleted or belongs to an account the user has left. */
export function forgetDocument(documentId: string): void {
  stopAssistant(documentId);
  rejectPending(documentId);
  dropSession(documentId);
}

/** Asks the last question again, in place of its failed answer. */
export function retryAssistant(documentId: string, documentTitle: string): void {
  const { thread } = getSession(documentId);
  const [question, answer] = thread.slice(-2);
  if (question?.role !== 'user' || answer?.role !== 'assistant' || isRunning(documentId)) return;
  updateSession(documentId, { thread: thread.slice(0, -2) });
  const { mode } = answer.request ?? {};
  void runAssistant({ documentId, documentTitle, instruction: question.text, mode });
}

/** Forgets the conversation, so that the next question starts fresh. The canvas stays as it is. */
export function startNewThread(documentId: string): void {
  stopAssistant(documentId);
  updateSession(documentId, { thread: [] });
}
