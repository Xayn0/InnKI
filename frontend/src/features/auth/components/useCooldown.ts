/** Counts down the seconds until something may be done again. */
import { useEffect, useState } from 'react';

export function useCooldown(seconds: number, startsNow: boolean) {
  const [remaining, setRemaining] = useState(startsNow ? seconds : 0);
  const isWaiting = remaining > 0;

  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => setRemaining((current) => current - 1), 1000);
    return () => clearInterval(timer);
  }, [isWaiting]);

  return { remaining, restart: () => setRemaining(seconds) };
}
