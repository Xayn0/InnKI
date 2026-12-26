import { Bell, BellOff, ChartNoAxesColumn, Coffee, Pause, Play, SkipForward } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Button, IconButton } from '@/shared/ui';
import { formatClock, formatMinutes } from '../../model/days';
import { getPlan } from '../../model/plans';
import {
  breakTargetOf,
  isBreakWaiting,
  phaseSeconds,
  shownSeconds,
  type Timer,
} from '../../model/timer';
import { useStudyStore } from '../../state/studyStore';
import {
  changeBreakTarget,
  dismissReadyBreak,
  endBreak,
  finishTimer,
  pauseTimer,
  resumeTimer,
  skipPhase,
  startBreakNow,
} from '../../state/timerActions';
import { useSoundStore } from '../../state/timerStore';

const BREAK_PRESETS = [5, 10, 15, 20] as const;

interface RunningTimerProps {
  timer: Timer;
  onDone: () => void;
  onOpenStatistics?: () => void;
}

/**
 * The timer menu for all active and waiting states:
 *   1. Waiting break prompt (after focus finishes — never starts automatically)
 *   2. Active/paused break stopwatch (always counts up, beeps every half interval)
 *   3. Focus countdown/stopwatch (with one-click Break button that pauses study)
 */
export function RunningTimer({ timer, onDone, onOpenStatistics }: RunningTimerProps) {
  const session = useStudyStore((s) =>
    timer.sessionId ? s.sessions.find(({ id }) => id === timer.sessionId) : undefined,
  );
  const { isSoundOn, setSoundOn } = useSoundStore();
  const plan = getPlan(timer.plan);
  const isBreak = timer.phase === 'break';
  const waiting = isBreakWaiting(timer);

  const headerTitle = isBreak
    ? waiting
      ? timer.sessionId === null
        ? 'Session complete'
        : 'Focus complete'
      : 'Break'
    : (session?.title ?? 'Studying');

  const headerSubtitle = isBreak
    ? waiting
      ? `${formatMinutes(breakTargetOf(timer) / 60)} break ready`
      : breakKindLabel(timer)
    : `${plan.name}${plan.focusMinutes !== null ? ` · round ${timer.round}` : ''}`;

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{headerTitle}</p>
          <p className="text-xs text-fg-muted">{headerSubtitle}</p>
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

      {waiting ? (
        <WaitingBreakBody timer={timer} onDone={onDone} />
      ) : isBreak ? (
        <ActiveBreakBody timer={timer} onDone={onDone} />
      ) : (
        <FocusBody timer={timer} hasBreaks={plan.focusMinutes !== null} onDone={onDone} />
      )}

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-fg-muted">
        <span className="truncate">
          {session
            ? `${formatMinutes(Math.floor(session.studiedSeconds / 60))} studied`
            : isBreak
              ? 'Counts upward'
              : 'Ready'}
        </span>
        {onOpenStatistics && (
          <button
            type="button"
            onClick={() => {
              onDone();
              onOpenStatistics();
            }}
            className="pressable inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-fg-muted hover:bg-surface-hover hover:text-fg"
          >
            <ChartNoAxesColumn aria-hidden className="size-3.5" />
            Statistics
          </button>
        )}
      </div>
    </div>
  );
}

function WaitingBreakBody({ timer, onDone }: { timer: Timer; onDone: () => void }) {
  const target = breakTargetOf(timer);
  return (
    <>
      <div className="py-4 text-center">
        <p role="timer" className="text-4xl font-semibold tracking-tight tabular-nums">
          0:00
        </p>
        <p className="mt-1 text-xs text-warning">
          Break ready · beeps every {formatInterval(target / 2)}
        </p>
      </div>
      <div className="flex flex-col gap-2">
        <Button variant="primary" onClick={() => void startBreakNow(target)} className="w-full">
          <Coffee />
          Start break
        </Button>
        <div className="flex gap-2">
          {timer.sessionId !== null ? (
            <>
              <Button className="flex-1" onClick={() => void endBreak({ startFocus: true })}>
                <Play />
                Start round {timer.round + 1}
              </Button>
              <Button
                onClick={() => {
                  onDone();
                  void finishTimer();
                }}
              >
                Finish
              </Button>
            </>
          ) : (
            <Button
              variant="ghost"
              className="flex-1"
              onClick={() => {
                onDone();
                dismissReadyBreak();
              }}
            >
              Dismiss
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

function ActiveBreakBody({ timer, onDone }: { timer: Timer; onDone: () => void }) {
  const target = breakTargetOf(timer);
  const elapsed = shownSeconds(timer);
  const overSeconds = Math.max(0, elapsed - target);
  const isOver = elapsed >= target;
  const isStandalone = timer.sessionId === null;
  const resumeLabel =
    timer.breakKind === 'mid-session' ? 'Continue studying' : `Start round ${timer.round + 1}`;

  return (
    <>
      <div className="py-4 text-center">
        <p role="timer" className="text-4xl font-semibold tracking-tight tabular-nums">
          {formatClock(elapsed)}
        </p>
        <p className={cn('mt-1 text-xs', isOver ? 'font-medium text-warning' : 'text-fg-muted')}>
          {!timer.isRunning
            ? 'Paused'
            : isOver
              ? `+${formatClock(overSeconds)} over ${formatMinutes(target / 60)}`
              : `Target ${formatMinutes(target / 60)} · beeps every ${formatInterval(target / 2)}`}
        </p>
        <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-active">
          <div
            style={{ width: `${Math.min(100, (timer.elapsed / Math.max(target, 1)) * 100)}%` }}
            className={isOver ? 'h-full bg-warning' : 'h-full bg-studied'}
          />
        </div>
        {isStandalone && (
          <div className="mt-3 flex justify-center gap-1" role="group" aria-label="Break target">
            {BREAK_PRESETS.map((minutes) => {
              const selected = Math.round(target / 60) === minutes;
              return (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => changeBreakTarget(minutes * 60)}
                  className={cn(
                    'pressable rounded-md px-2 py-0.5 text-xs font-medium tabular-nums',
                    selected
                      ? 'bg-warning-soft text-warning'
                      : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                  )}
                >
                  {minutes}m
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        {isStandalone ? (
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
            <Button
              variant={timer.isRunning ? 'primary' : 'secondary'}
              className="flex-1"
              onClick={() => {
                onDone();
                void endBreak({ startFocus: false });
              }}
            >
              End break
            </Button>
          </div>
        ) : (
          <>
            <Button
              variant="primary"
              className="w-full"
              onClick={() => void endBreak({ startFocus: true })}
            >
              <Play />
              {resumeLabel}
            </Button>
            <div className="flex gap-2">
              <Button className="flex-1" onClick={() => void endBreak({ startFocus: false })}>
                End break
              </Button>
              <Button
                onClick={() => {
                  onDone();
                  void finishTimer();
                }}
              >
                Finish
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

function FocusBody({
  timer,
  hasBreaks,
  onDone,
}: {
  timer: Timer;
  hasBreaks: boolean;
  onDone: () => void;
}) {
  const total = phaseSeconds(timer);
  const statusText = timer.isRunning
    ? 'Focus'
    : timer.elapsed === 0
      ? `Ready for round ${timer.round}`
      : 'Paused';
  const resumeText = timer.elapsed === 0 ? `Start round ${timer.round}` : 'Go on';

  return (
    <>
      <div className="py-4 text-center">
        <p role="timer" className="text-4xl font-semibold tracking-tight tabular-nums">
          {formatClock(shownSeconds(timer))}
        </p>
        <p className="mt-1 text-xs text-fg-muted">{statusText}</p>
        {total !== null && (
          <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-active">
            <div
              style={{ width: `${Math.min(100, (timer.elapsed / total) * 100)}%` }}
              className="h-full bg-accent"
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
            {resumeText}
          </Button>
        )}
        <Button onClick={() => void startBreakNow()} title="Pause studying and start a break">
          <Coffee />
          Break
        </Button>
        {hasBreaks && (
          <IconButton label="Go to break prompt" onClick={skipPhase}>
            <SkipForward />
          </IconButton>
        )}
      </div>
      <div className="mt-2">
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-center text-fg-muted hover:text-fg"
          onClick={() => {
            onDone();
            void finishTimer();
          }}
        >
          Finish session
        </Button>
      </div>
    </>
  );
}

function breakKindLabel(timer: Timer): string {
  switch (timer.breakKind) {
    case 'mid-session':
      return 'Mid-session break · study paused';
    case 'planned':
      return `Planned break · after round ${timer.round}`;
    default:
      return 'Standalone break';
  }
}

function formatInterval(seconds: number): string {
  const rounded = Math.round(seconds);
  if (rounded % 60 === 0) return formatMinutes(rounded / 60);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}
