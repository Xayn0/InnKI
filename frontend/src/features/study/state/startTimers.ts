/** The ways a timer begins. What happens to it afterwards is in `timerActions`. */
import type { StudyPlanId, StudySession } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { prepareBell } from '../lib/bell';
import { startableSession } from '../model/sessions';
import { startTimer } from '../model/timer';
import { notebookName, useNotebookStore } from './notebookStore';
import { useStudyStore } from './studyStore';
import { getTimer, setTimer } from './timerStore';

/** The message that a session begins or is over. Only the latest one matters. */
export const SESSION_TOAST = 'study-session';

/** Starts a timer. During a booked session, the time belongs to that one. */
export async function startStudying(plan: StudyPlanId, notebookId: string | null): Promise<void> {
  prepareBell();
  toast.dismiss(SESSION_TOAST);
  const now = Date.now();
  const booked = startableSession(useStudyStore.getState().sessions, now);
  if (booked) {
    setTimer(startTimer(booked.id, plan, now));
    return;
  }
  const session: StudySession = {
    id: crypto.randomUUID(),
    notebookId,
    title: notebookName(notebookId) ?? 'Studying',
    plan,
    startsAt: new Date(now).toISOString(),
    plannedMinutes: null,
    goals: [],
    studiedSeconds: 0,
    reviewedAt: null,
  };
  setTimer(startTimer(session.id, plan, now));
  const isAdded = await useStudyStore.getState().add(session);
  if (!isAdded && getTimer()?.sessionId === session.id) setTimer(null);
}

/** Opens the notebook of a booked session and starts its timer. */
export function startSession(session: StudySession): void {
  prepareBell();
  toast.dismiss(SESSION_TOAST);
  const { notebooks, open } = useNotebookStore.getState();
  if (notebooks.some(({ id }) => id === session.notebookId)) open(session.notebookId ?? '');
  setTimer(startTimer(session.id, session.plan, Date.now()));
}
