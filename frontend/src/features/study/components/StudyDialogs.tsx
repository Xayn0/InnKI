import { assertNever } from '@/shared/lib/assert';
import { isBooked } from '../model/sessions';
import { useStudyDialogStore } from '../state/studyDialogStore';
import { useStudyStore } from '../state/studyStore';
import { BookingDialog } from './booking/BookingDialog';
import { PerformanceReviewDialog } from './report/PerformanceReviewDialog';
import { ReviewDialog } from './review/ReviewDialog';
import { SessionDialog } from './review/SessionDialog';

export function StudyDialogs() {
  const { dialog, close } = useStudyDialogStore();
  const sessionId = dialog && 'sessionId' in dialog ? dialog.sessionId : null;
  const session = useStudyStore((s) => s.sessions.find(({ id }) => id === sessionId));
  if (!dialog) return null;

  switch (dialog.type) {
    case 'book':
      return <BookingDialog request={dialog} onClose={close} />;
    case 'session':
      return session && isBooked(session) && <SessionDialog session={session} onClose={close} />;
    case 'review':
      return session && <ReviewDialog key={session.id} session={session} onClose={close} />;
    case 'performance-review':
      return (
        <PerformanceReviewDialog
          key={dialog.reportId ?? 'performance-review'}
          reportId={dialog.reportId}
          onClose={close}
        />
      );
    default:
      return assertNever(dialog);
  }
}
