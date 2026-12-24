import { SettingsRow, Switch } from '@/shared/ui';
import { useLoadAssistantAccount } from '../../hooks/useAssistantAccount';
import { LOOKS_INTO_NOTES, setNoteAccess, useNoteAccess } from '../../state/noteAccess';
import { useSettingsStore } from '../../state/settingsStore';
import { ModelPicker } from '../composer/ModelPicker';
import { OwnAccount } from './OwnAccount';

/** The assistant section of the settings: model, auto-accept, other notes and the user's own AI account. */
export function AssistantSettings() {
  useLoadAssistantAccount();
  const autoAccept = useSettingsStore((state) => state.autoAccept);
  const setAutoAccept = useSettingsStore((state) => state.setAutoAccept);
  const looksIntoNotes = useNoteAccess();
  return (
    <div className="text-sm">
      <SettingsRow
        title="Model"
        description="Auto uses the best model that is available. You can also choose a free one yourself, or with an account of your own, see below, any other."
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
      <SettingsRow
        title={LOOKS_INTO_NOTES}
        description="The titles of your latest documents then go along with each question, and the AI can open up to three of them. You can always add one yourself with @."
      >
        <Switch
          aria-label={LOOKS_INTO_NOTES}
          checked={looksIntoNotes}
          onCheckedChange={setNoteAccess}
        />
      </SettingsRow>
      <OwnAccount />
    </div>
  );
}
