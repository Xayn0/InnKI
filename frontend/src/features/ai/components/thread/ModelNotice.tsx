import { openAssistantSettings } from '../../state/settingsDialogStore';

/**
 * Says that a free model answered in Claude's place (see lib/substitute.ts): in full the first time,
 * in one line after that.
 */
export function ModelNotice({ isBrief }: { isBrief: boolean }) {
  if (isBrief) return <p className="text-xs text-fg-muted">Answered by a free model</p>;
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
        Use your own account
      </button>
    </div>
  );
}
