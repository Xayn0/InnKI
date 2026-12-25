import type { StudyGoal, StudySession } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { NEW_NOTEBOOK, type BookingForm } from '../model/booking';
import { formatDay, formatTime } from '../model/days';
import { notebookName, useNotebookStore } from './notebookStore';
import { useStudyStore } from './studyStore';

/**
 * Stores a checked form as a session, or as the new state of `edited`. Creates the notebook first if it
 * is a new one. Resolves to false when something failed, which the user has then been told.
 */
export async function bookSession(
  form: BookingForm,
  startsAt: Date,
  edited?: StudySession,
): Promise<boolean> {
  const topic = form.title.trim();
  const isNew = form.notebookId === NEW_NOTEBOOK;
  const notebook = isNew ? await useNotebookStore.getState().create(topic) : null;
  if (isNew && !notebook) return false;

  const notebookId = notebook?.id ?? form.notebookId;
  const details = {
    notebookId,
    title: topic || (notebookName(notebookId) ?? 'Studying'),
    plan: form.plan,
    startsAt: startsAt.toISOString(),
    plannedMinutes: form.minutes,
    goals: form.goals
      .map((goal) => goal.trim())
      .filter(Boolean)
      .map(toGoal),
  };
  const { add, update } = useStudyStore.getState();
  if (edited) return update(edited.id, details);

  const session = { ...details, id: crypto.randomUUID(), studiedSeconds: 0, reviewedAt: null };
  if (!(await add(session))) return false;
  toast.success('Booked. Now you only have to show up.', {
    description: `${session.title}: ${formatDay(startsAt, new Date())} at ${formatTime(startsAt)}`,
  });
  return true;
}

function toGoal(text: string): StudyGoal {
  return { text, isReached: null, note: '' };
}
