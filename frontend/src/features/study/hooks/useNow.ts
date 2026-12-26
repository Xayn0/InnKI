import { useEffect, useState } from 'react';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export function useNow(every: 'second' | 'minute' = 'minute'): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), every === 'second' ? SECOND : MINUTE);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
