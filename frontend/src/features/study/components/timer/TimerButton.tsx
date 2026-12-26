/**
 * The study timer in the header: an icon while there is none, and the clock while one runs or waits.
 * Auto-opens its popover when a focus block finishes or a break reaches its target (without starting
 * the next phase).
 */
import { Coffee, Timer as TimerIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatClock } from '../../model/days';
import { advance, isBreakWaiting, shownSeconds, type Timer } from '../../model/timer';
import { useTimerStore } from '../../state/timerStore';
import { RunningTimer } from './RunningTimer';
import { StartTimer } from './StartTimer';

interface TimerButtonProps {
  /** Opens the Statistics dashboard from inside the timer menu. */
  onOpenStatistics?: () => void;
}

export function TimerButton({ onOpenStatistics }: TimerButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const timer = useTimerStore((s) => s.timer);
  const promptVersion = useTimerStore((s) => s.popoverPromptVersion);
  const close = () => setIsOpen(false);

  useEffect(() => {
    if (promptVersion > 0) setIsOpen(true);
  }, [promptVersion]);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      {timer ? (
        <RunningTimerParts timer={timer} onDone={close} onOpenStatistics={onOpenStatistics} />
      ) : (
        <>
          <PopoverTrigger asChild>
            <IconButton label="Study timer">
              <TimerIcon />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent align="end" aria-label="Study timer" className="w-88">
            <StartTimer onDone={close} onOpenStatistics={onOpenStatistics} />
          </PopoverContent>
        </>
      )}
    </Popover>
  );
}

/** Its own component, so that only this renders every second. */
function RunningTimerParts({
  timer,
  onDone,
  onOpenStatistics,
}: {
  timer: Timer;
  onDone: () => void;
  onOpenStatistics?: () => void;
}) {
  // Another window may be the one that counts, and it reports only now and then.
  const shown = advance(timer, useNow('second').getTime()).timer;
  const waiting = isBreakWaiting(shown);
  const isBreak = shown.phase === 'break';
  const clock = formatClock(shownSeconds(shown));
  const title = waiting
    ? 'Break ready · InnKI'
    : isBreak
      ? `Break ${clock} · InnKI`
      : `${clock} · InnKI`;
  useWindowTitle(title);
  const isFocus = shown.phase === 'focus' && shown.isRunning;

  const ariaLabel = waiting
    ? 'Study timer, break ready'
    : `Study timer, ${shown.isRunning ? shown.phase : 'paused'}`;

  return (
    <>
      <PopoverTrigger
        aria-label={ariaLabel}
        className={cn(
          'pressable flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium tabular-nums pointer-coarse:h-10 pointer-coarse:text-sm',
          isFocus
            ? 'bg-accent-soft text-accent'
            : isBreak
              ? 'bg-warning-soft text-warning hover:opacity-90'
              : 'bg-surface-active text-fg-muted hover:text-fg',
        )}
      >
        {isBreak ? (
          <Coffee aria-hidden className="size-4" />
        ) : (
          <TimerIcon aria-hidden className="size-4" />
        )}
        {waiting ? 'Break' : clock}
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Study timer" className="w-76 p-4">
        <RunningTimer timer={shown} onDone={onDone} onOpenStatistics={onOpenStatistics} />
      </PopoverContent>
    </>
  );
}

/** The clock stays in sight while the user is in another tab. */
function useWindowTitle(title: string): void {
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    return () => {
      document.title = 'InnKI';
    };
  }, []);
}
