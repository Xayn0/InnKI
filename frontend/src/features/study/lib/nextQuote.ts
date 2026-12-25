import { readStorage, writeStorage } from '@/shared/lib/storage';
import { pickQuote, type Outcome, type Quote } from '../model/quotes';

const KEY = 'innki.quotes';
const REMEMBERED = 20;

/** A line for the end of a session, other than the latest ones in this browser. */
export function nextQuote(outcome: Outcome): Quote {
  const recent = readRecent();
  const quote = pickQuote(outcome, recent);
  writeStorage(KEY, JSON.stringify([quote.text, ...recent].slice(0, REMEMBERED)));
  return quote;
}

/** Keeps the author attribution on a single-line toast, and leaves plain quips unquoted. */
export function formatQuoteLine(quote: Quote): string {
  return quote.author ? `“${quote.text}” — ${quote.author}` : quote.text;
}

function readRecent(): string[] {
  try {
    const recent: unknown = JSON.parse(readStorage(KEY) ?? '[]');
    return Array.isArray(recent) ? recent.filter((text) => typeof text === 'string') : [];
  } catch {
    return [];
  }
}
