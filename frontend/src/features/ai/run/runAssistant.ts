/**
 * One question to the assistant, from the snapshot to the last event. A run belongs to a conversation
 * about a document, not to a component: it goes on while the panel is closed or another tab is in front.
 */
import { nanoid } from 'nanoid';
import { getCanvas } from '@/features/canvas';
import { trackWork } from '@/services/persistence';
import { AssistantError, toFailure } from '../api/AssistantError';
import { streamAgentRun } from '../api/streamAgentRun';
import { buildRunContext } from '../context/buildRunContext';
import { describeChange } from '../proposals/describeChange';
import {
  CHANGES_VERSION,
  PROTOCOL_VERSION,
  SECTIONS_VERSION,
  type AgentMode,
  type AgentRunRequest,
  type CanvasContext,
} from '../protocol';
import {
  allThreads,
  changeStateOf,
  dropSession,
  getMessages,
  getSession,
  isRunning,
  setMessages,
  updateSession,
} from '../state/assistantStore';
import { chosenNotes, forgetChosenNote } from '../state/chosenNotes';
import { tabKeyFor } from '../state/connectionStore';
import { serverVersion } from '../state/modelStore';
import { useSettingsStore } from '../state/settingsStore';
import {
  applyEvent,
  countProposal,
  finishAnswer,
  newExchange,
  noteChange,
  toHistory,
  updateAnswer,
  type Activity,
  type AssistantMessage,
} from '../state/thread';
import { openThread } from '../state/threads';
import { endRun, startRun, stopRun } from './activeRuns';
import { askWithNotes } from './askWithNotes';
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

/**
 * Asks a question in the open conversation. Outcomes, errors included, end up there, also when the user
 * has opened another one in the meantime. The document can be closed, but its session stays until the
 * answer is there to be saved.
 */
export function runAssistant(question: Question): Promise<void> {
  if (isRunning(question.documentId)) return Promise.resolve();
  return trackWork(question.documentId, answerQuestion(question));
}

async function answerQuestion(question: Question): Promise<void> {
  const { documentId, documentTitle, instruction } = question;
  const { mode: chosenMode, model, scope, answerStyle } = useSettingsStore.getState();
  const asked = { mode: question.mode ?? chosenMode, model };
  const { threadId, thread, pending } = getSession(documentId);
  const chosen = chosenNotes(documentId);
  const [userMessage, answer] = newExchange(instruction, asked);
  setMessages(documentId, threadId, [...thread, userMessage, answer]);
  /** The answer as it is now. Null once the user has deleted the conversation or the document. */
  const findAnswer = () =>
    getMessages(documentId, threadId).find(
      (message): message is AssistantMessage => message.id === answer.id,
    ) ?? null;
  const change = (apply: (current: AssistantMessage) => AssistantMessage) => {
    if (!findAnswer()) return;
    const current = getMessages(documentId, threadId);
    setMessages(documentId, threadId, updateAnswer(current, answer.id, apply));
  };

  const { signal } = startRun(documentId, threadId);
  const input = new InputWatch();
  let placer: ProposalPlacer | null = null;
  try {
    const canvas = getCanvas(documentId);
    if (!canvas) throw new AssistantError('no_canvas', 'Open the document and ask again.');
    const loadedVersion = serverVersion();
    const settings = { scope, answerStyle, pending };
    const context = await buildRunContext(canvas, documentTitle, settings, signal);
    signal.throwIfAborted();

    const version = await loadedVersion;
    const results = new ProposalPlacer(canvas, context, input);
    placer = results;
    const request: AgentRunRequest = {
      ...asked,
      version: PROTOCOL_VERSION,
      instruction,
      answerStyle,
      history:
        version >= CHANGES_VERSION
          ? toHistory(thread, (id) => changeStateOf(documentId, id))
          : toHistory(thread),
      canvas: canvasFor(version, context.canvas),
    };
    const ownKey = tabKeyFor(model);
    const send = async (attachments: Pick<AgentRunRequest, 'notes' | 'library'>) => {
      let requested: string[] = [];
      const complete = { ...request, ...attachments };
      for await (const event of streamAgentRun(complete, { signal, ownKey })) {
        if (event.type === 'proposal') {
          const { proposal } = event;
          const placed = await results.place(proposal, signal);
          const what = describeChange(proposal, context);
          change((current) => noteChange(current, { id: proposal.id, what }));
          if (placed) change((current) => countProposal(current, placed));
        } else {
          if (event.type === 'notes.requested') requested = event.noteIds;
          change((current) => applyEvent(current, event));
        }
        signal.throwIfAborted();
      }
      return requested;
    };
    const onActivity = (activity: Activity) =>
      change((current) => applyEvent(current, { type: 'activity', ...activity }));
    await askWithNotes({ documentId, chosen, version, signal, send, onActivity });
  } catch (error) {
    change((current) =>
      signal.aborted
        ? finishAnswer(current, { status: 'stopped' })
        : finishAnswer(current, { status: 'failed', failure: toFailure(error) }),
    );
  } finally {
    input.stop();
    endRun(documentId, threadId);
  }

  const finished = findAnswer();
  if (!finished) return;
  placer?.showResults();
  announceAnswer({ documentId, documentTitle, threadId, answer: finished });
}

/** What a server of some version understands. It would refuse a request with anything else. */
function canvasFor(version: number, canvas: CanvasContext): CanvasContext {
  return version >= SECTIONS_VERSION ? canvas : { ...canvas, sections: undefined };
}

/** Stops the answer that is being written in the open conversation. */
export function stopAssistant(documentId: string): void {
  stopRun(documentId, getSession(documentId).threadId);
}

/** Ends everything about a document that is deleted or belongs to an account the user has left. */
export function forgetDocument(documentId: string): void {
  for (const threadId of Object.keys(allThreads(getSession(documentId)))) {
    stopRun(documentId, threadId);
  }
  rejectPending(documentId);
  forgetChosenNote(documentId);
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

/** Starts fresh. Earlier conversations are kept, also one with an answer that is being written. */
export function startNewThread(documentId: string): void {
  if (getSession(documentId).thread.length > 0) openThread(documentId, nanoid());
}
