import { Dialog, DialogContent } from '@/shared/ui';
import { useSettingsDialogStore } from '../../state/settingsDialogStore';
import { AssistantSettings } from './AssistantSettings';

/** Opens from within the assistant, so that a hint like "use your own account" is one tap away. */
export function AssistantSettingsDialog() {
  const isOpen = useSettingsDialogStore((state) => state.isOpen);
  const setOpen = useSettingsDialogStore((state) => state.setOpen);
  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent title="Assistant settings">
        <AssistantSettings />
      </DialogContent>
    </Dialog>
  );
}
