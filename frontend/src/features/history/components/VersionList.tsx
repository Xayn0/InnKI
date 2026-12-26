/** Lists the versions of a document. The arrow keys move the selection. */
import type { KeyboardEvent } from 'react';
import type { DocumentVersionMeta, VersionReason } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { formatFullTime, formatPlainTime } from '../model/formatTime';

/** Why a version was kept, in plain words. */
const REASONS: Record<VersionReason, string> = {
  open: 'Before editing',
  auto: 'Saved snapshot',
  'before-restore': 'Before restore',
  'before-ai': 'Before AI change',
};

interface VersionListProps {
  versions: DocumentVersionMeta[];
  selectedId: string;
  /** Marks the versions that look like the canvas does now. */
  currentHash: string | null;
  onSelect: (id: string) => void;
}

export function VersionList({ versions, selectedId, currentHash, onSelect }: VersionListProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const selected = versions.findIndex(({ id }) => id === selectedId);
    const next = indexAfterKey(event.key, selected, versions.length);
    const version = next !== null && versions[next];
    if (!version) return;
    event.preventDefault();
    onSelect(version.id);
    event.currentTarget.querySelectorAll<HTMLElement>('[role=option]')[next]?.focus();
  };

  return (
    <div
      role="listbox"
      aria-label="Earlier versions"
      onKeyDown={handleKeyDown}
      className="flex shrink-0 flex-col gap-0.5 overflow-y-auto overscroll-contain border-border p-2 max-sm:max-h-40 max-sm:border-b sm:w-64 sm:border-r"
    >
      {versions.map(({ id, savedAt, reason, sceneHash }) => {
        const isSelected = id === selectedId;
        return (
          <button
            key={id}
            type="button"
            role="option"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            title={formatFullTime(savedAt)}
            onClick={() => onSelect(id)}
            className={cn(
              'pressable flex min-h-11 flex-col items-start justify-center rounded-md px-2.5 py-1.5 text-left focus-visible:-outline-offset-2 pointer-coarse:min-h-12',
              isSelected
                ? 'bg-accent-soft text-fg'
                : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
            )}
          >
            <span className={cn('truncate text-sm', isSelected && 'font-medium text-fg')}>
              {formatPlainTime(savedAt)}
            </span>
            <span className="truncate text-xs text-fg-muted">
              {REASONS[reason] ?? 'Saved snapshot'}
              {sceneHash === currentHash && ' · Same as current'}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Goes around at both ends. Null for keys that do not move the selection. */
function indexAfterKey(key: string, index: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return (index + 1) % count;
    case 'ArrowUp':
    case 'ArrowLeft':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
