/** The study timer in the header: an icon while there is none, and the clock while one runs. */
import { Timer as TimerIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { IconButton, Popover, PopoverContent, PopoverTrigger } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatClock } from '../../model/days';
import { advance, shownSeconds, type Timer } from '../../model/timer';
import { useTimerStore } from '../../state/timerStore';
import { RunningTimer } from './RunningTimer';
import { StartTimer } from './StartTimer';

export function TimerButton() {
  const [isOpen, setIsOpen] = useState(false);
  const timer = useTimerStore((s) => s.timer);
  const close = () => setIsOpen(false);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      {timer ? (
        <RunningTimerParts timer={timer} onDone={close} />
      ) : (
        <>
          <PopoverTrigger asChild>
            <IconButton label="Study timer">
              <TimerIcon />
            </IconButton>
          </PopoverTrigger>
          <PopoverContent align="end" aria-label="Study timer" className="w-88">
            <StartTimer onDone={close} />
          </PopoverContent>
        </>
      )}
    </Popover>
  );
}

/** Its own component, so that only this renders every second. */
function RunningTimerParts({ timer, onDone }: { timer: Timer; onDone: () => void }) {
  // Another window may be the one that counts, and it reports only now and then.
  const shown = advance(timer, useNow('second').getTime()).timer;
  const clock = formatClock(shownSeconds(shown));
  useWindowTitle(`${clock} · InnKI`);
  const isFocus = shown.phase === 'focus' && shown.isRunning;

  return (
    <>
      <PopoverTrigger
        aria-label={`Study timer, ${shown.isRunning ? shown.phase : 'paused'}`}
        className={cn(
          'pressable flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium tabular-nums pointer-coarse:h-10 pointer-coarse:text-sm',
          isFocus ? 'bg-accent-soft text-accent' : 'bg-surface-active text-fg-muted hover:text-fg',
        )}
      >
        <TimerIcon aria-hidden className="size-4" />
        {clock}
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Study timer" className="w-72 p-4">
        <RunningTimer timer={shown} onDone={onDone} />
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
