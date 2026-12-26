import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useAuth } from '@/features/auth';
import { getCanvas } from '@/features/canvas';
import { matchesShortcut } from '@/shared/lib/shortcut';
import { fetchOwnModels } from '../api/accountApi';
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

export function useAnswerView(documentId: string, ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (ref.current) return registerAnswerView(documentId, ref.current);
  }, [documentId, ref]);
}

export function useLoadAssistantAccount(): void {
  const { status, user } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    void loadModels();
    if (status === 'loading') return;
    refreshConnections().catch(() => undefined);
  }, [status, userId]);
}

export function useConnectedProviders(): ProviderId[] {
  const state = useConnectionStore();
  return PROVIDER_IDS.filter((id) => keyLocation(state, id) !== null);
}

const OVERLAYS = '[role="dialog"], [role="menu"], [role="listbox"]';

export function useAssistantShortcuts(documentId: string | null): void {
  useEffect(() => {
    if (documentId === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const inOverlay = event.target instanceof Element && event.target.closest(OVERLAYS) !== null;
      if (event.defaultPrevented || inOverlay) return;
      if (event.key === 'Escape' && isRunning(documentId)) {
        stopAssistant(documentId);
      } else if (matchesShortcut(event, 'Mod+Enter') && getSession(documentId).pending.length > 0) {
        void acceptPending(documentId);
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [documentId]);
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

export function useFollowEnd(scrollerRef: RefObject<HTMLElement | null>, itemCount: number) {
  const listRef = useRef<HTMLOListElement>(null);
  const isFollowing = useRef(true);
  const lastTop = useRef(0);

  useLayoutEffect(() => {
    isFollowing.current = true;
  }, [itemCount]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const list = listRef.current;
    if (!scroller || !list) return;
    const observer = new ResizeObserver(() => {
      if (isFollowing.current) scroller.scrollTop = scroller.scrollHeight;
    });
    observer.observe(list);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scrollerRef]);

  const handleScroll = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const { scrollTop, scrollHeight, clientHeight } = scroller;
    if (scrollHeight - scrollTop - clientHeight < END_DISTANCE) isFollowing.current = true;
    else if (scrollTop < lastTop.current) isFollowing.current = false;
    lastTop.current = scrollTop;
  };

  return { listRef, handleScroll };
}

export type OwnModelList =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; models: OwnModelsResponse['models'] };

export function useOwnModels(provider: ProviderId): OwnModelList {
  const key = useConnectionStore(({ tabKeys }) => tabKeys[provider] ?? null);
  const [list, setList] = useState<OwnModelList>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetchOwnModels(provider, key, signal).then(
      (models) => {
        if (!signal.aborted) setList({ status: 'ready', models });
      },
      (error: unknown) => {
        if (!signal.aborted) setList({ status: 'failed', message: toFailure(error).message });
      },
    );
    return () => controller.abort();
  }, [provider, key]);

  return list;
}
