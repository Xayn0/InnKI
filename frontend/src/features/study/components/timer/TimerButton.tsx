import { Coffee, Timer as TimerIcon } from 'lucide-react';
import { useEffect } from 'react';
import { cn } from '@/shared/lib/cn';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatClock } from '../../model/days';
import { advance, isBreakWaiting, shownSeconds, type Timer } from '../../model/timer';
import { setTimerPopoverOpen, useTimerStore } from '../../state/timerStore';
import { RunningTimer } from './RunningTimer';
import { StartTimer } from './StartTimer';

interface TimerButtonProps {
  onOpenStatistics?: () => void;
}

export function TimerButton({ onOpenStatistics }: TimerButtonProps) {
  const timer = useTimerStore((s) => s.timer);
  const isOpen = useTimerStore((s) => s.isPopoverOpen);
  const close = () => setTimerPopoverOpen(false);

  return (
    <Popover open={isOpen} onOpenChange={setTimerPopoverOpen}>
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

function RunningTimerParts({
  timer,
  onDone,
  onOpenStatistics,
}: {
  timer: Timer;
  onDone: () => void;
  onOpenStatistics?: () => void;
}) {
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
