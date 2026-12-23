import { Sparkles } from 'lucide-react';
import { useAssistantStatus } from '@/features/ai';
import { Button, Spinner, Tooltip } from '@/shared/ui';
import { getWorkspaceAction } from '../../actions/workspaceActions';
import { selectFocusedDocumentId, useEditorStore } from '../../state/editorStore';

/** Opens the assistant, and shows what it is doing while its panel is closed. */
export function ShowAssistantButton() {
  const toggle = getWorkspaceAction('toggle-assistant');
  const documentId = useEditorStore(selectFocusedDocumentId);
  const { isRunning, pendingCount } = useAssistantStatus(documentId ?? '');
  const label = pendingCount > 0 ? `Show assistant (${pendingCount} pending)` : 'Show assistant';

  return (
    <Tooltip content={label} shortcut={toggle.shortcut}>
      <Button
        variant="ghost"
        aria-label={label}
        onClick={toggle.run}
        className="text-ai hover:bg-ai-soft pointer-coarse:px-3"
      >
        {isRunning ? <Spinner /> : <Sparkles aria-hidden />}
        <span className="max-sm:hidden">Assistant</span>
        {/* On phones there is only room for a short name, and not next to the number of changes. */}
        {pendingCount === 0 && <span className="sm:hidden">Ask AI</span>}
        {pendingCount > 0 && (
          <span className="min-w-4.5 rounded-full bg-ai px-1 text-xs leading-4.5 text-ai-fg tabular-nums">
            {pendingCount}
          </span>
        )}
      </Button>
    </Tooltip>
  );
}
