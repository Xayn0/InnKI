import { ClipboardCopy } from 'lucide-react';
import { canCopyPicture } from '@/features/export';
import { IconButton } from '@/shared/ui';
import { copySelectionAsPicture } from '../../actions/exportActions';

/** For the toolbar of the selection, where the browser lets pictures be copied. */
export function CopyPictureButton({ documentId }: { documentId: string }) {
  if (!canCopyPicture()) return null;
  return (
    <IconButton label="Copy as picture" onClick={() => copySelectionAsPicture(documentId)}>
      <ClipboardCopy />
    </IconButton>
  );
}
