import type { ModelRef } from '../../protocol';
import { openAssistantSettings } from '../../state/settingsDialogStore';
import { CompanyIcon } from '../composer/CompanyIcon';

interface ModelNoticeProps {
  model: ModelRef;
  isSubstitute: boolean;
  isBrief: boolean;
}

/**
 * Shows which model and provider answered, with a tiny company icon. When a free model stepped in
 * for Claude, the first answer of the thread also explains that.
 */
export function ModelNotice({ model, isSubstitute, isBrief }: ModelNoticeProps) {
  const who = model.service ? `${model.label} · ${model.service}` : model.label;
  return (
    <div className="text-xs text-fg-muted">
      <p className="flex items-center gap-1.5">
        <CompanyIcon modelId={model.id} label={model.label} service={model.service} />
        <span className="truncate">{who}</span>
      </p>
      {isSubstitute && !isBrief && (
        <>
          <p className="mt-1 text-pretty">
            Claude was not available, so {model.label}
            {model.service ? ` (${model.service})` : ''} answered. Check the result with care.
          </p>
          <button
            type="button"
            onClick={openAssistantSettings}
            className="pressable rounded-sm py-1 font-medium text-accent hover:underline pointer-coarse:py-3"
          >
            Use your own account
          </button>
        </>
      )}
    </div>
  );
}
