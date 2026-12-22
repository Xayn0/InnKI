import { isClaude } from '../../state/modelStore';
import { openAssistantSettings } from '../../state/settingsDialogStore';
import { AUTO_MODEL } from '../../state/settingsStore';
import type { AssistantMessage } from '../../state/thread';

/**
 * Says so when a free model answered although the user could expect Claude: free models misread
 * handwriting more often, and the user should know to double-check.
 */
export function ModelNotice({ answer: { request, model } }: { answer: AssistantMessage }) {
  if (!request || !model || isClaude(model.id)) return null;
  const expectedClaude = request.model === AUTO_MODEL || isClaude(request.model);
  if (!expectedClaude) return null;
  return (
    <p className="text-xs text-pretty text-fg-muted">
      Claude was not available, so a free model answered. Check the result with care.{' '}
      <button
        type="button"
        onClick={openAssistantSettings}
        className="pressable rounded-sm font-medium text-accent hover:underline pointer-coarse:py-3"
      >
        Get Claude
      </button>
    </p>
  );
}
