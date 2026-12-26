import { toast } from '@/shared/ui';
import type { BookedSession } from '../model/sessions';
import { useStudyStore } from './studyStore';

export async function cancelSession(session: BookedSession): Promise<boolean> {
  const isRemoved = await useStudyStore.getState().remove(session.id);
  if (!isRemoved) return false;
  toast.info(`Cancelled “${session.title}”`, {
    action: { label: 'Undo', onClick: () => void useStudyStore.getState().add(session) },
  });
  return true;
}
