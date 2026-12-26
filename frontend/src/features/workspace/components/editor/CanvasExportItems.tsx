import { getCanvas } from '@/features/canvas';
import { DropdownMenuItem } from '@/shared/ui';
import { exportEntries } from '../../actions/exportActions';

export function CanvasExportItems({ documentId }: { documentId: string }) {
  const selection = getCanvas(documentId)?.getSelection();
  return exportEntries(documentId, selection).map(({ label, icon: Icon, run }) => (
    <DropdownMenuItem key={label} icon={<Icon />} onSelect={run}>
      {label}
    </DropdownMenuItem>
  ));
}
