import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { IconButton, Spinner } from '@/shared/ui';
import type { ThreadSummary } from '../../state/threads';
import { formatWhen } from './formatWhen';

interface ConversationListProps {
  /** Most recent first. */
  threads: readonly ThreadSummary[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (thread: ThreadSummary) => void;
}

/** The conversations about a document: what each was about, and when, or that it is still running. */
export function ConversationList({ threads, activeId, onOpen, onDelete }: ConversationListProps) {
  const [now] = useState(() => new Date());
  return (
    <ul className="max-h-80 overflow-y-auto">
      {threads.map((thread) => {
        const { id, title, updatedAt, isRunning } = thread;
        const isActive = id === activeId;
        return (
          <li
            key={id}
            className={cn(
              'group flex items-center rounded-md pr-0.5',
              isActive ? 'bg-surface-active' : 'hover:bg-surface-hover',
            )}
          >
            <button
              type="button"
              aria-current={isActive || undefined}
              onClick={() => onOpen(id)}
              className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left focus-visible:-outline-offset-2 pointer-coarse:h-11"
            >
              <span className="min-w-0 flex-1 truncate">{title}</span>
              {isRunning ? (
                <Spinner label="Answering" className="shrink-0 text-fg-muted" />
              ) : (
                <time dateTime={updatedAt} className="shrink-0 text-xs text-fg-muted tabular-nums">
                  {formatWhen(new Date(updatedAt), now)}
                </time>
              )}
            </button>
            <IconButton
              size="sm"
              label={`Delete “${title}”`}
              onClick={() => onDelete(thread)}
              // Without hover, it is always visible.
              className="pointer-fine:not-focus-visible:not-group-hover:opacity-0"
            >
              <Trash2 className="size-4!" />
            </IconButton>
          </li>
        );
      })}
    </ul>
  );
}
