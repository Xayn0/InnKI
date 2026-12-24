/** Keyboard-accessible list of earlier versions with plain-words timestamps. */
import type { KeyboardEvent } from 'react';
import type { DocumentVersionMeta } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { formatFullTime, formatPlainTime, reasonLabel } from '../model/formatTime';

interface VersionListProps {
  versions: DocumentVersionMeta[];
  selectedId: string | null;
  currentHash: string | null;
  onSelect: (id: string) => void;
}

export function VersionList({ versions, selectedId, currentHash, onSelect }: VersionListProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (versions.length === 0) return;
    const index = versions.findIndex((version) => version.id === selectedId);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = (index + 1) % versions.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + versions.length) % versions.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = versions.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = versions[nextIndex];
    if (target) onSelect(target.id);
    event.currentTarget.querySelectorAll<HTMLElement>('[role=option]')[nextIndex]?.focus();
  };

  return (
    <div
      role="listbox"
      aria-label="Earlier versions"
      onKeyDown={handleKeyDown}
      className="flex shrink-0 flex-col gap-0.5 overflow-y-auto overscroll-contain border-border p-2 max-sm:max-h-40 max-sm:border-b sm:w-64 sm:border-r"
    >
      {versions.map((version) => {
        const isSelected = version.id === selectedId;
        const isCurrent = currentHash !== null && version.sceneHash === currentHash;
        const plainTime = formatPlainTime(version.savedAt);
        const fullTime = formatFullTime(version.savedAt);
        return (
          <button
            key={version.id}
            type="button"
            role="option"
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            title={fullTime}
            onClick={() => onSelect(version.id)}
            className={cn(
              'pressable flex min-h-11 flex-col items-start justify-center rounded-md px-2.5 py-1.5 text-left focus-visible:-outline-offset-2 pointer-coarse:min-h-12',
              isSelected
                ? 'bg-accent-soft text-fg'
                : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
            )}
          >
            <span className={cn('truncate text-sm', isSelected && 'font-medium text-fg')}>
              {plainTime}
            </span>
            <span className="truncate text-xs text-fg-muted">
              {reasonLabel(version.reason)}
              {isCurrent ? ' · Same as current' : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}
