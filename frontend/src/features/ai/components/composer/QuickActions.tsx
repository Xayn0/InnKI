import { Button } from '@/shared/ui';
import { QUICK_ACTIONS, type QuickAction } from '../../lib/quickActions';

interface QuickActionsProps {
  onRun: (action: QuickAction) => void;
  disabled?: boolean;
}

/** One-tap requests, so that common questions need no keyboard. */
export function QuickActions({ onRun, disabled }: QuickActionsProps) {
  return (
    <div className="flex flex-wrap gap-1 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[scrollbar-width:none]">
      {QUICK_ACTIONS.map((action) => (
        <Button
          key={action.label}
          size="sm"
          disabled={disabled}
          onClick={() => onRun(action)}
          className="flex-1 border-transparent bg-surface-hover font-normal hover:bg-surface-active focus-visible:-outline-offset-2 pointer-coarse:px-2 pointer-coarse:text-[13px]"
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}
