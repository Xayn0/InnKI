import { useCallback, useState, useSyncExternalStore } from 'react';
import { useAuth } from '@/features/auth';
import { getCanvas } from '@/features/canvas';
import { matchesShortcut } from '@/shared/lib/shortcut';
import { fetchOwnModels, type OwnKey } from '../api/accountApi';
import { toFailure } from '../api/AssistantError';
import { PROVIDER_IDS } from '../lib/providers';
import type { OwnModelsResponse, ProviderId } from '../protocol';
import { acceptPending } from '../run/pendingChanges';
import { stopAssistant } from '../run/runAssistant';
import { followCanvas, registerAnswerView } from '../run/runBridge';
import { allThreads, getSession, isRunning, useSession } from '../state/assistantStore';
import { keyLocation, refreshConnections, useConnectionStore } from '../state/connectionStore';
import { loadModels } from '../state/modelStore';
import { runningAnswer } from '../state/thread';

export function useAnswerView(documentId: string) {
  return useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      const unregister = registerAnswerView(documentId, node);
      return () => {
        unregister();
      };
    },
    [documentId],
  );
}

const getNull = () => null;

export function useLoadAssistantAccount(): void {
  const { status, user } = useAuth();
  const userId = user?.id;
  const subscribe = useCallback(
    (onChange: () => void) => {
      void onChange;
      void loadModels();
      if (status !== 'loading' && (userId === undefined || userId.length > 0)) {
        refreshConnections().catch(() => undefined);
      }
      return () => {};
    },
    [status, userId],
  );
  useSyncExternalStore(subscribe, getNull, getNull);
}

export function useConnectedProviders(): ProviderId[] {
  const state = useConnectionStore();
  return PROVIDER_IDS.filter((id) => keyLocation(state, id) !== null);
}

const OVERLAYS = '[role="dialog"], [role="menu"], [role="listbox"]';

export function useAssistantShortcuts(documentId: string | null) {
  return useCallback(
    (node: HTMLElement | null) => {
      if (!node || documentId === null) return;
      const handleKeyDown = (event: KeyboardEvent) => {
        const inOverlay =
          event.target instanceof Element && event.target.closest(OVERLAYS) !== null;
        if (event.defaultPrevented || inOverlay) return;
        if (event.key === 'Escape' && isRunning(documentId)) {
          stopAssistant(documentId);
        } else if (
          matchesShortcut(event, 'Mod+Enter') &&
          getSession(documentId).pending.length > 0
        ) {
          void acceptPending(documentId);
        } else {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      };
      window.addEventListener('keydown', handleKeyDown, { capture: true });
      return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
    },
    [documentId],
  );
}

export function useAssistantStatus(documentId: string): {
  isRunning: boolean;
  pendingCount: number;
} {
  const running = useSession(documentId, (session) =>
    Object.values(allThreads(session)).some((thread) => runningAnswer(thread) !== null),
  );
  const pendingCount = useSession(documentId, ({ pending }) => pending.length);
  return { isRunning: running, pendingCount };
}

export type CanvasStatus = 'closed' | 'empty' | 'selection' | 'content';

export function useCanvasStatus(documentId: string): CanvasStatus {
  const subscribe = useCallback(
    (onChange: () => void) => followCanvas(documentId, onChange),
    [documentId],
  );
  return useSyncExternalStore(subscribe, () => {
    const canvas = getCanvas(documentId);
    if (!canvas) return 'closed';
    if (canvas.getSelection().length > 0) return 'selection';
    return canvas.getScene().order.length > 0 ? 'content' : 'empty';
  });
}

const END_DISTANCE = 48;

function createFollowEnd() {
  let scroller: HTMLElement | null = null;
  let list: HTMLOListElement | null = null;
  let isFollowing = true;
  let lastTop = 0;
  let observer: ResizeObserver | null = null;

  const disconnect = () => {
    observer?.disconnect();
    observer = null;
  };

  const connect = () => {
    disconnect();
    if (!scroller || !list) return;
    const target = scroller;
    observer = new ResizeObserver(() => {
      if (isFollowing) target.scrollTop = target.scrollHeight;
    });
    observer.observe(list);
    observer.observe(target);
  };

  return {
    scrollerRef: (node: HTMLElement | null) => {
      if (!node) return;
      scroller = node;
      connect();
      return () => {
        if (scroller === node) scroller = null;
        disconnect();
      };
    },
    listRef: (node: HTMLOListElement | null) => {
      if (!node) return;
      list = node;
      connect();
      return () => {
        if (list === node) list = null;
        disconnect();
      };
    },
    follow: () => {
      isFollowing = true;
    },
    handleScroll: () => {
      if (!scroller) return;
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      if (scrollHeight - scrollTop - clientHeight < END_DISTANCE) isFollowing = true;
      else if (scrollTop < lastTop) isFollowing = false;
      lastTop = scrollTop;
    },
  };
}

export function useFollowEnd(itemCount: number) {
  const [controller] = useState(createFollowEnd);
  const subscribe = useCallback(
    (onChange: () => void) => {
      void onChange;
      if (itemCount >= 0) controller.follow();
      return () => {};
    },
    [controller, itemCount],
  );
  useSyncExternalStore(subscribe, getNull, getNull);

  return {
    scrollerRef: controller.scrollerRef,
    listRef: controller.listRef,
    handleScroll: controller.handleScroll,
  };
}

export type OwnModelList =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; models: OwnModelsResponse['models'] };

const LOADING_MODELS: OwnModelList = { status: 'loading' };

function createOwnModelsStore() {
  let list: OwnModelList = LOADING_MODELS;
  let controller: AbortController | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => list,
    subscribe: (provider: ProviderId, key: OwnKey | null) => (listener: () => void) => {
      listeners.add(listener);
      controller?.abort();
      const next = new AbortController();
      controller = next;
      list = LOADING_MODELS;
      const { signal } = next;
      fetchOwnModels(provider, key, signal).then(
        (models) => {
          if (signal.aborted) return;
          list = { status: 'ready', models };
          notify();
        },
        (error: unknown) => {
          if (signal.aborted) return;
          list = { status: 'failed', message: toFailure(error).message };
          notify();
        },
      );
      return () => {
        listeners.delete(listener);
        next.abort();
        if (controller === next) controller = null;
      };
    },
  };
}

export function useOwnModels(provider: ProviderId): OwnModelList {
  const key = useConnectionStore(({ tabKeys }) => tabKeys[provider] ?? null);
  const [store] = useState(createOwnModelsStore);
  const subscribe = useCallback(
    (onChange: () => void) => store.subscribe(provider, key)(onChange),
    [store, provider, key],
  );
  return useSyncExternalStore(subscribe, store.getSnapshot);
}
