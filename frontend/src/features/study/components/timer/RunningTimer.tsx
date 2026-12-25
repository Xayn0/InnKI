import { Bell, BellOff, Pause, Play, SkipForward } from 'lucide-react';
import { Button, IconButton } from '@/shared/ui';
import { formatClock, formatMinutes } from '../../model/days';
import { getPlan } from '../../model/plans';
import { phaseSeconds, shownSeconds, type Timer } from '../../model/timer';
import { useStudyStore } from '../../state/studyStore';
import { finishTimer, pauseTimer, resumeTimer, skipPhase } from '../../state/timerActions';
import { useSoundStore } from '../../state/timerStore';

interface RunningTimerProps {
  timer: Timer;
  onDone: () => void;
}

/** The clock in large, with everything that can be done to it. */
export function RunningTimer({ timer, onDone }: RunningTimerProps) {
  const session = useStudyStore((s) => s.sessions.find(({ id }) => id === timer.sessionId));
  const { isSoundOn, setSoundOn } = useSoundStore();
  const plan = getPlan(timer.plan);
  const total = phaseSeconds(timer);
  const isBreak = timer.phase === 'break';
  const hasBreaks = plan.focusMinutes !== null;

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{session?.title}</p>
          <p className="text-xs text-fg-muted">
            {plan.name}
            {hasBreaks && ` · round ${timer.round}`}
          </p>
        </div>
        <IconButton
          label={isSoundOn ? 'Turn the bell off' : 'Turn the bell on'}
          size="sm"
          onClick={() => setSoundOn(!isSoundOn)}
          className="-mt-1 -mr-1"
        >
          {isSoundOn ? <Bell /> : <BellOff />}
        </IconButton>
      </div>

      <div className="py-4 text-center">
        <p role="timer" className="text-4xl font-semibold tracking-tight tabular-nums">
          {formatClock(shownSeconds(timer))}
        </p>
        <p className="mt-1 text-xs text-fg-muted">
          {timer.isRunning ? (isBreak ? 'Break' : 'Focus') : 'Paused'}
        </p>
        {total !== null && (
          <div aria-hidden className="mt-3 h-1 overflow-hidden rounded-full bg-surface-active">
            <div
              style={{ width: `${Math.min(100, (timer.elapsed / total) * 100)}%` }}
              className={isBreak ? 'h-full bg-fg-subtle' : 'h-full bg-accent'}
            />
          </div>
        )}
      </div>

      <div className="flex gap-2">
        {timer.isRunning ? (
          <Button onClick={pauseTimer} className="flex-1">
            <Pause />
            Pause
          </Button>
        ) : (
          <Button variant="primary" onClick={resumeTimer} className="flex-1">
            <Play />
            Go on
          </Button>
        )}
        {hasBreaks && (
          <IconButton label={isBreak ? 'Skip the break' : 'Take the break now'} onClick={skipPhase}>
            <SkipForward />
          </IconButton>
        )}
        <Button
          onClick={() => {
            onDone();
            void finishTimer();
          }}
        >
          Finish
        </Button>
      </div>
      <p className="mt-3 text-center text-xs text-fg-muted">
        {formatMinutes(Math.floor((session?.studiedSeconds ?? 0) / 60))} studied in this session
      </p>
    </div>
  );
}
