import { Button } from '@/shared/ui';
import { QUICK_ACTIONS } from '../../lib/quickActions';
import type { AgentMode } from '../../protocol';
import { PDF_ACTIONS } from './pdfSuggestions';

interface QuickActionsProps {
  onRun: (instruction: string, mode?: AgentMode) => void;
  hasSelection: boolean;
  isPdf?: boolean;
  disabled?: boolean;
}

/** One-tap requests, so that common questions need no keyboard. */
export function QuickActions({ onRun, hasSelection, isPdf, disabled }: QuickActionsProps) {
  return (
    <div
      // On phones it scrolls sideways, which must not close the drawer it is in.
      data-no-swipe
      className="flex flex-wrap gap-1 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none]"
    >
      {(isPdf ? PDF_ACTIONS : QUICK_ACTIONS).map(
        ({ label, instruction, selectionInstruction, mode }) => (
          <Button
            key={label}
            size="sm"
            disabled={disabled}
            onClick={() => onRun((hasSelection && selectionInstruction) || instruction, mode)}
            className="flex-1 border-transparent bg-surface-hover font-normal hover:bg-surface-active focus-visible:-outline-offset-2 pointer-coarse:px-2 pointer-coarse:text-[13px]"
          >
            {label}
          </Button>
        ),
      )}
    </div>
  );
}
