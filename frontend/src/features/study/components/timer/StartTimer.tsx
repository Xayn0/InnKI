import { CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import type { StudyPlanId } from '@/services/persistence';
import { readStorage, writeStorage } from '@/shared/lib/storage';
import { Button, Select } from '@/shared/ui';
import { STUDY_PLANS } from '../../model/plans';
import { startableSession } from '../../model/sessions';
import { useNotebookStore } from '../../state/notebookStore';
import { startStudying } from '../../state/startTimers';
import { openStudyDialog } from '../../state/studyDialogStore';
import { useStudyStore } from '../../state/studyStore';
import { PlanPicker } from './PlanPicker';

const LAST_PLAN_KEY = 'innki.study-plan';

/** Starts a timer without any planning. */
export function StartTimer({ onDone }: { onDone: () => void }) {
  const booked = useStudyStore((s) => startableSession(s.sessions, Date.now()));
  const isReady = useStudyStore((s) => s.status === 'ready');
  const { notebooks, currentId } = useNotebookStore();
  const [plan, setPlan] = useState<StudyPlanId>(() => booked?.plan ?? readLastPlan());
  const [notebookId, setNotebookId] = useState(currentId ?? '');

  const start = () => {
    writeStorage(LAST_PLAN_KEY, plan);
    onDone();
    void startStudying(plan, notebookId || null);
  };

  return (
    <div className="space-y-3">
      <PlanPicker value={plan} onChange={setPlan} />
      {booked ? (
        <p className="text-xs text-pretty text-fg-muted">
          This counts for the session you booked:{' '}
          <span className="font-medium text-fg">{booked.title}</span>
        </p>
      ) : (
        notebooks.length > 0 && (
          <label className="flex items-center gap-3 text-xs text-fg-muted">
            <span className="shrink-0">Counts for</span>
            <Select
              value={notebookId}
              onChange={(event) => setNotebookId(event.target.value)}
              className="min-w-0 flex-1"
            >
              <option value="">No notebook</option>
              {notebooks.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
        )
      )}
      <div className="flex gap-2">
        <Button variant="primary" onClick={start} disabled={!isReady} className="flex-1">
          Start
        </Button>
        <Button
          onClick={() => {
            onDone();
            openStudyDialog({ type: 'book', notebookId: currentId ?? undefined });
          }}
        >
          <CalendarPlus />
          Book for later
        </Button>
      </div>
    </div>
  );
}

function readLastPlan(): StudyPlanId {
  const last = readStorage(LAST_PLAN_KEY);
  return STUDY_PLANS.find(({ id }) => id === last)?.id ?? 'pomodoro';
}
