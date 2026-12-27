import { Check, X } from 'lucide-react';
import type { StudyGoal } from '@/services/persistence';
import { Button, Dialog, DialogContent, DialogFooter } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatDay, formatMinutes, formatTime } from '../../model/days';
import { getPlan } from '../../model/plans';
import { canModifySession } from '../../model/schedule';
import { endOf, startableSession, statusOf, type BookedSession } from '../../model/sessions';
import { cancelSession } from '../../state/cancelSession';
import { useNotebookStore } from '../../state/notebookStore';
import { startSession } from '../../state/startTimers';
import { openStudyDialog } from '../../state/studyDialogStore';
import { useTimerStore } from '../../state/timerStore';
import { StatusMark } from '../StatusMark';

const STATUS_TEXT = {
  upcoming: 'Not started yet',
  running: 'Going on now',
  done: 'Done',
  partly: 'Less than half of it',
  missed: 'Missed',
};

interface SessionDialogProps {
  session: BookedSession;
  onClose: () => void;
}

export function SessionDialog({ session, onClose }: SessionDialogProps) {
  const now = useNow();
  const nowMs = now.getTime();
  const activeSessionId = useTimerStore((s) => s.timer?.sessionId);
  const isActiveTimer = activeSessionId === session.id;
  const isStartable = !isActiveTimer && startableSession([session], nowMs) !== null;
  const notebook = useNotebookStore((s) => s.notebooks.find(({ id }) => id === session.notebookId));
  const status = statusOf(session, nowMs);
  const isModifiable = canModifySession(session, nowMs);
  const isOver = !isActiveTimer && !isStartable && status !== 'upcoming';
  const canReview = session.goals.length > 0 && session.reviewedAt === null && status !== 'missed';

  const facts = [
    `${formatTime(session.startsAt)} to ${formatTime(new Date(endOf(session)))}`,
    getPlan(session.plan).name,
    ...(notebook && notebook.name !== session.title ? [notebook.name] : []),
  ];

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        size="sm"
        title={session.title}
        description={`${formatDay(new Date(session.startsAt), now)}, ${facts.join(' · ')}`}
      >
        <p className="flex items-center gap-2">
          <StatusMark status={status} />
          {STATUS_TEXT[status]}
          {session.studiedSeconds >= 60 && (
            <span className="text-fg-muted">
              {formatMinutes(session.studiedSeconds / 60)} of{' '}
              {formatMinutes(session.plannedMinutes)}
            </span>
          )}
        </p>
        {session.goals.length > 0 && (
          <ul className="mt-4 space-y-2.5 border-t border-border pt-4">
            {session.goals.map((goal, index) => (
              <GoalLine key={index} goal={goal} />
            ))}
          </ul>
        )}
        <DialogFooter>
          {isModifiable && (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  onClose();
                  void cancelSession(session);
                }}
                className="mr-auto -ml-3 text-danger"
              >
                Cancel session
              </Button>
              <Button onClick={() => openStudyDialog({ type: 'book', basis: session })}>
                Change
              </Button>
            </>
          )}
          {isOver && (
            <Button
              variant={canReview ? 'secondary' : 'primary'}
              onClick={() => openStudyDialog({ type: 'book', basis: session, isCopy: true })}
            >
              Book it again
            </Button>
          )}
          {isOver && canReview && (
            <Button
              variant="primary"
              onClick={() => openStudyDialog({ type: 'review', sessionId: session.id })}
            >
              Look back
            </Button>
          )}
          {isStartable && (
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                startSession(session);
              }}
            >
              Start now
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GoalLine({ goal: { text, isReached, note } }: { goal: StudyGoal }) {
  return (
    <li className="flex gap-2">
      <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
        {isReached === true && <Check className="size-4 text-studied" />}
        {isReached === false && <X className="size-4 text-danger" />}
        {isReached === null && <span className="size-1.5 rounded-full bg-fg-subtle" />}
      </span>
      <span className="min-w-0 wrap-anywhere">
        {text}
        {isReached !== null && (
          <span className="sr-only">{isReached ? ' (reached)' : ' (not reached)'}</span>
        )}
        {note && <span className="block text-pretty text-fg-muted">{note}</span>}
      </span>
    </li>
  );
}
