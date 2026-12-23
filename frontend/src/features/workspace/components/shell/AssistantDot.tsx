import { useAssistantStatus } from '@/features/ai';
import { cn } from '@/shared/lib/cn';
import { selectFocusedDocumentId, useEditorStore } from '../../state/editorStore';
import { selectIsPanelOpen, useIsCompactScreen, usePanelStore } from '../../state/panelStore';

/**
 * On the button of the assistant: an answer is on its way, or changes are waiting. The open panel says
 * so itself.
 */
export function AssistantDot() {
  const documentId = useEditorStore(selectFocusedDocumentId);
  const { isRunning, pendingCount } = useAssistantStatus(documentId ?? '');
  const isPanelOpen = usePanelStore(selectIsPanelOpen('assistant', useIsCompactScreen()));
  if (isPanelOpen || (!isRunning && pendingCount === 0)) return null;
  return (
    <span
      role="status"
      aria-label={isRunning ? 'Answering' : 'Changes are waiting'}
      className={cn(
        'absolute top-1.5 right-1.5 size-2 rounded-full bg-accent ring-2 ring-surface-sidebar',
        isRunning && 'motion-safe:animate-pulse',
      )}
    />
  );
}
