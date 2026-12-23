import { SettingsRow, Switch } from '@/shared/ui';
import { useLoadAssistantAccount } from '../../hooks/useAssistantAccount';
import { useSettingsStore } from '../../state/settingsStore';
import { ModelPicker } from '../composer/ModelPicker';
import { OwnAccount } from './OwnAccount';

/** The assistant section of the settings: model, auto-accept and the user's own AI account. */
export function AssistantSettings() {
  useLoadAssistantAccount();
  const autoAccept = useSettingsStore((state) => state.autoAccept);
  const setAutoAccept = useSettingsStore((state) => state.setAutoAccept);
  return (
    <div className="text-sm">
      <SettingsRow
        title="Model"
        description="Auto uses the best model that is available. With an account of your own, see below, you can use any other."
      >
        <ModelPicker />
      </SettingsRow>
      <SettingsRow
        title="Accept new content automatically"
        description="Results go straight onto the canvas, and you can undo each one. Changes to what is already there, such as edits and erasing, always wait for you."
      >
        <Switch
          aria-label="Accept new content automatically"
          checked={autoAccept}
          onCheckedChange={setAutoAccept}
        />
      </SettingsRow>
      <OwnAccount />
    </div>
  );
}
