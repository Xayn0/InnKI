import { nanoid } from 'nanoid';
import { create } from 'zustand';
import { postAiJson, streamAiSse } from '@/features/ai';
import { truncate } from '@/shared/lib/truncate';
import { toast } from '@/shared/ui';
import {
  buildStudyAnalyticsDigest,
  formatRangeLabel,
  summarizePreviousReports,
} from '../model/reportData';
import type {
  ResolvedModel,
  StoredStudyReport,
  StudyChatEvent,
  StudyChatMessage,
  StudyChatRequest,
  StudyReviewRequest,
  StudyReviewResponse,
} from '../model/reportTypes';
import { useNotebookStore } from './notebookStore';
import { reportStorage, type ReportStorage } from './reportStorage';
import { openStudyDialog, useStudyDialogStore } from './studyDialogStore';
import { useStudyStore } from './studyStore';

export const MAX_CHAT_USER_CHARS = 6_000;
export const MAX_CHAT_TURN_CHARS = 12_000;

export interface GenerateReportOptions {
  fromDate: string | null;
  toDate: string | null;
  model: string;
  now?: Date;
}

export interface ChatStreamState {
  isStreaming: boolean;
  streamingText: string;
  pendingUserText?: string;
  error: string | null;
}

interface StudyReportState {
  accountId: string | null;
  status: 'idle' | 'loading' | 'ready';
  reports: StoredStudyReport[];
  generating: boolean;
  generatingRangeLabel: string | null;
  generationError: string | null;
  chatStreams: Record<string, ChatStreamState>;

  load(accountId: string | null): Promise<void>;
  clear(): void;
  generateReport(options: GenerateReportOptions): Promise<StoredStudyReport | null>;
  cancelGeneration(): void;
  sendChatMessage(reportId: string, model: string, text: string): Promise<void>;
  cancelChat(reportId: string, options?: { discardPending?: boolean }): void;
  dismissChatError(reportId: string): void;
  deleteReport(reportId: string): Promise<void>;
}

const MAX_CHAT_HISTORY = 40;

let activeStorage: ReportStorage = reportStorage;
let generationController: AbortController | null = null;
let loadSequence = 0;
const chatControllers = new Map<string, AbortController>();

export function setReportStorage(storage: ReportStorage): void {
  activeStorage = storage;
}

function abortAllControllers(): void {
  generationController?.abort();
  generationController = null;
  for (const controller of chatControllers.values()) {
    controller.abort();
  }
  chatControllers.clear();
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return fallback;
}

export const useStudyReportStore = create<StudyReportState>()((set, get) => ({
  accountId: null,
  status: 'idle',
  reports: [],
  generating: false,
  generatingRangeLabel: null,
  generationError: null,
  chatStreams: {},

  async load(accountId) {
    const isAccountChange = get().accountId !== accountId;
    if (isAccountChange) {
      abortAllControllers();
      set({
        accountId,
        status: 'loading',
        reports: [],
        generating: false,
        generatingRangeLabel: null,
        generationError: null,
        chatStreams: {},
      });
    } else if (get().status === 'idle') {
      set({ status: 'loading' });
    }

    const token = ++loadSequence;
    try {
      const stored = await activeStorage.list(accountId);
      if (token !== loadSequence || get().accountId !== accountId) return;
      set({ reports: stored, status: 'ready' });
    } catch (error) {
      console.warn('Study performance reviews could not be loaded', error);
      if (token !== loadSequence || get().accountId !== accountId) return;
      set({ status: 'ready' });
    }
  },

  clear() {
    loadSequence += 1;
    abortAllControllers();
    set({
      accountId: null,
      status: 'idle',
      reports: [],
      generating: false,
      generatingRangeLabel: null,
      generationError: null,
      chatStreams: {},
    });
  },

  async generateReport({ fromDate, toDate, model, now = new Date() }) {
    generationController?.abort();
    const controller = new AbortController();
    generationController = controller;

    const { sessions, breaks } = useStudyStore.getState();
    const { notebooks } = useNotebookStore.getState();
    const { accountId, reports: existingReports } = get();
    const rangeLabel = formatRangeLabel({ fromDate, toDate });
    const analytics = buildStudyAnalyticsDigest({
      sessions,
      breaks,
      notebooks,
      fromDate,
      toDate,
      now,
    });
    const previousReports = summarizePreviousReports(existingReports);

    set({
      generating: true,
      generatingRangeLabel: rangeLabel,
      generationError: null,
    });

    const payload: StudyReviewRequest = {
      model,
      rangeLabel,
      fromDate,
      toDate,
      analytics,
      previousReports,
    };

    try {
      const response = await postAiJson<StudyReviewResponse>('/api/study/review', payload, {
        model,
        signal: controller.signal,
      });
      if (controller.signal.aborted || get().accountId !== accountId) return null;

      const entry: StoredStudyReport = {
        id: nanoid(),
        accountId,
        createdAt: new Date().toISOString(),
        rangeLabel,
        fromDate,
        toDate,
        requestedModel: model,
        resolvedModel: response.resolvedModel,
        analytics,
        report: response.report,
        chat: [],
      };

      try {
        await activeStorage.save(entry);
      } catch (storageError) {
        console.warn('Study performance review could not be saved locally', storageError);
      }

      if (controller.signal.aborted || get().accountId !== accountId) return null;

      set((state) => ({
        reports: [entry, ...state.reports.filter((item) => item.id !== entry.id)],
        generating: false,
        generatingRangeLabel: null,
        generationError: null,
      }));

      if (useStudyDialogStore.getState().dialog?.type !== 'performance-review') {
        toast.success('Performance review ready', {
          description: entry.report.title,
          action: {
            label: 'Open report',
            onClick: () => openStudyDialog({ type: 'performance-review', reportId: entry.id }),
          },
        });
      }
      return entry;
    } catch (error) {
      if (controller.signal.aborted) {
        if (generationController === controller) {
          set({ generating: false, generatingRangeLabel: null });
        }
        return null;
      }
      const message = errorMessage(error, 'Could not generate your performance review.');
      set({
        generating: false,
        generatingRangeLabel: null,
        generationError: message,
      });
      toast.error('Performance review failed', { description: message });
      return null;
    } finally {
      if (generationController === controller) {
        generationController = null;
      }
    }
  },

  cancelGeneration() {
    generationController?.abort();
    generationController = null;
    set({
      generating: false,
      generatingRangeLabel: null,
      generationError: null,
    });
  },

  async sendChatMessage(reportId, model, text) {
    const trimmed = text.trim();
    if (!trimmed) return;
    const existingStream = get().chatStreams[reportId];
    if (existingStream?.isStreaming) return;
    if (
      existingStream?.error &&
      existingStream.pendingUserText &&
      existingStream.pendingUserText !== trimmed
    ) {
      return;
    }

    const target = get().reports.find((item) => item.id === reportId);
    if (!target) return;

    if (trimmed.length > MAX_CHAT_USER_CHARS) {
      set((state) => ({
        chatStreams: {
          ...state.chatStreams,
          [reportId]: {
            isStreaming: false,
            streamingText: '',
            error: `Message is too long. Please keep questions under ${MAX_CHAT_USER_CHARS.toLocaleString()} characters.`,
          },
        },
      }));
      return;
    }

    const accountId = get().accountId;
    const history = target.chat
      .slice(-MAX_CHAT_HISTORY)
      .map((turn) => ({
        role: turn.role,
        text: truncate(turn.text, MAX_CHAT_TURN_CHARS).trim(),
      }))
      .filter((turn) => turn.text.length > 0);
    const userCreatedAt = new Date().toISOString();

    set((state) => ({
      chatStreams: {
        ...state.chatStreams,
        [reportId]: {
          isStreaming: true,
          streamingText: '',
          pendingUserText: trimmed,
          error: null,
        },
      },
    }));

    const controller = new AbortController();
    chatControllers.set(reportId, controller);

    const priorReports = summarizePreviousReports(
      get().reports.filter(
        (item) =>
          item.id !== reportId &&
          new Date(item.createdAt).getTime() <= new Date(target.createdAt).getTime(),
      ),
    );

    const payload: StudyChatRequest = {
      model,
      report: target.report,
      rangeLabel: target.rangeLabel,
      analytics: target.analytics,
      previousReports: priorReports,
      history,
      message: trimmed,
    };

    let resolvedModel: ResolvedModel | undefined;
    let accumulated = '';
    let completedText: string | null = null;
    let failureMessage: string | null = null;

    try {
      for await (const event of streamAiSse<StudyChatEvent>('/api/study/chat', payload, {
        model,
        signal: controller.signal,
      })) {
        if (controller.signal.aborted || get().accountId !== accountId) return;
        if (event.type === 'run.started') {
          resolvedModel = event.model;
        } else if (event.type === 'message.delta') {
          accumulated += event.text;
          set((state) => ({
            chatStreams: {
              ...state.chatStreams,
              [reportId]: {
                isStreaming: true,
                streamingText: accumulated,
                pendingUserText: trimmed,
                error: null,
              },
            },
          }));
        } else if (event.type === 'run.completed') {
          completedText = event.text || accumulated;
        } else if (event.type === 'run.failed') {
          failureMessage = event.error.message;
        }
      }

      if (controller.signal.aborted || get().accountId !== accountId) return;

      if (failureMessage) {
        set((state) => ({
          chatStreams: {
            ...state.chatStreams,
            [reportId]: {
              isStreaming: false,
              streamingText: '',
              pendingUserText: trimmed,
              error: failureMessage,
            },
          },
        }));
        return;
      }

      const finalText = truncate((completedText ?? accumulated).trim(), MAX_CHAT_TURN_CHARS).trim();
      if (!finalText) {
        set((state) => ({
          chatStreams: {
            ...state.chatStreams,
            [reportId]: {
              isStreaming: false,
              streamingText: '',
              pendingUserText: trimmed,
              error: 'The assistant returned an empty reply.',
            },
          },
        }));
        return;
      }

      const userMessage: StudyChatMessage = {
        id: nanoid(),
        role: 'user',
        text: trimmed,
        createdAt: userCreatedAt,
      };
      const assistantMessage: StudyChatMessage = {
        id: nanoid(),
        role: 'assistant',
        text: finalText,
        createdAt: new Date().toISOString(),
        model: resolvedModel,
      };

      const latest = get().reports.find((item) => item.id === reportId);
      if (!latest) return;

      const updated: StoredStudyReport = {
        ...latest,
        chat: [...latest.chat, userMessage, assistantMessage],
      };

      let saved = false;
      try {
        await activeStorage.save(updated);
        saved = true;
      } catch (storageError) {
        console.warn('Study chat reply could not be saved locally', storageError);
      }

      if (get().accountId !== accountId) return;
      if (controller.signal.aborted && !saved) return;

      set((state) => {
        const hasNewerStream =
          chatControllers.has(reportId) && chatControllers.get(reportId) !== controller;
        const nextStreams = { ...state.chatStreams };
        if (!hasNewerStream && nextStreams[reportId]?.pendingUserText === trimmed) {
          delete nextStreams[reportId];
        }
        return {
          reports: state.reports.map((item) => {
            if (item.id !== reportId) return item;
            if (item.chat.some((msg) => msg.id === userMessage.id)) return item;
            return { ...item, chat: [...item.chat, userMessage, assistantMessage] };
          }),
          chatStreams: nextStreams,
        };
      });
    } catch (error) {
      if (controller.signal.aborted) {
        set((state) => {
          const current = state.chatStreams[reportId];
          if (!current || !current.isStreaming) return state;
          const nextStreams = { ...state.chatStreams };
          delete nextStreams[reportId];
          return { chatStreams: nextStreams };
        });
        return;
      }
      const message = errorMessage(error, 'Could not get a reply. Please try again.');
      set((state) => ({
        chatStreams: {
          ...state.chatStreams,
          [reportId]: {
            isStreaming: false,
            streamingText: '',
            pendingUserText: trimmed,
            error: message,
          },
        },
      }));
    } finally {
      if (chatControllers.get(reportId) === controller) {
        chatControllers.delete(reportId);
      }
    }
  },

  cancelChat(reportId, options) {
    const controller = chatControllers.get(reportId);
    controller?.abort();
    chatControllers.delete(reportId);
    set((state) => {
      const current = state.chatStreams[reportId];
      if (!options?.discardPending && current?.pendingUserText) {
        return {
          chatStreams: {
            ...state.chatStreams,
            [reportId]: {
              isStreaming: false,
              streamingText: '',
              pendingUserText: current.pendingUserText,
              error: 'Reply stopped. Retry or dismiss to continue.',
            },
          },
        };
      }
      const nextStreams = { ...state.chatStreams };
      delete nextStreams[reportId];
      return { chatStreams: nextStreams };
    });
  },

  dismissChatError(reportId) {
    if (get().chatStreams[reportId]?.isStreaming) return;
    set((state) => {
      if (!(reportId in state.chatStreams)) return state;
      const nextStreams = { ...state.chatStreams };
      delete nextStreams[reportId];
      return { chatStreams: nextStreams };
    });
  },

  async deleteReport(reportId) {
    get().cancelChat(reportId, { discardPending: true });
    set((state) => ({
      reports: state.reports.filter((item) => item.id !== reportId),
    }));
    try {
      await activeStorage.remove(reportId);
    } catch (storageError) {
      console.warn('Study performance review could not be deleted locally', storageError);
    }
  },
}));
