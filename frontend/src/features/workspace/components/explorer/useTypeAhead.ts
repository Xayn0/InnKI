import { useRef } from 'react';
import type { ExplorerRow } from '../../model/library';

/** Typing pauses longer than this start a new search. */
const PAUSE_MS = 700;

/** Finds rows by the beginning of their name, which the user types one letter at a time. */
export function useTypeAhead(rows: ExplorerRow[]) {
  const typed = useRef({ text: '', at: 0 });

  return (key: string, time: number, currentIndex: number): ExplorerRow | undefined => {
    const search = typed.current;
    const continues = time - search.at < PAUSE_MS;
    search.text = (continues ? search.text : '') + key.toLowerCase();
    search.at = time;
    // A new search starts after the current row, so repeating a letter cycles through matches.
    const start = continues ? currentIndex : currentIndex + 1;
    const inOrder = [...rows.slice(start), ...rows.slice(0, start)];
    return inOrder.find(({ item }) => item.name.toLowerCase().startsWith(search.text));
  };
}
