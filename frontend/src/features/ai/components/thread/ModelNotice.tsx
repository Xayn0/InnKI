import { isClaude } from '../../state/modelStore';
import { openAssistantSettings } from '../../state/settingsDialogStore';
import { AUTO_MODEL } from '../../state/settingsStore';
import type { AssistantMessage } from '../../state/thread';

/**
 * Says so when a free model answered although the user could expect Claude: free models misread
 * handwriting more often, and the user should know to double-check.
 */
export function ModelNotice({ answer: { request, model, failure } }: { answer: AssistantMessage }) {
  if (!request || !model || failure || isClaude(model.id)) return null;
  const expectedClaude = request.model === AUTO_MODEL || isClaude(request.model);
  if (!expectedClaude) return null;
  return (
    <div className="text-xs text-fg-muted">
      <p className="text-pretty">
        Claude was not available, so a free model answered. Check the result with care.
      </p>
      <button
        type="button"
        onClick={openAssistantSettings}
        className="pressable rounded-sm py-1 font-medium text-accent hover:underline pointer-coarse:py-3"
      >
        Get Claude
      </button>
    </div>
  );
}
