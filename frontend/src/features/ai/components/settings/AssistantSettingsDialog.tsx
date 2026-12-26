import { Dialog, DialogContent } from '@/shared/ui';
import { useSettingsDialogStore } from '../../state/settingsDialogStore';
import { AssistantSettings } from './AssistantSettings';

export function AssistantSettingsDialog() {
  const isOpen = useSettingsDialogStore((state) => state.isOpen);
  const setOpen = useSettingsDialogStore((state) => state.setOpen);
  return (
    <Dialog open={isOpen} onOpenChange={setOpen}>
      <DialogContent title="AI settings">
        <AssistantSettings />
      </DialogContent>
    </Dialog>
  );
}
