import { keyHeaders } from './accountApi';
import { interruptedError } from './AssistantError';
import { requestApi } from './requestApi';
import { SseParser } from './SseParser';
import { tabKeyFor } from '../state/connectionStore';

const SILENCE_LIMIT_MS = 45_000;
const DEFAULT_TERMINAL_EVENTS: ReadonlySet<string> = new Set(['run.completed', 'run.failed']);

export interface AiJsonOptions {
  model: string;
  signal?: AbortSignal;
}

export interface AiSseOptions {
  model: string;
  signal: AbortSignal;
  terminalEvents?: ReadonlySet<string>;
}

export async function postAiJson<TResponse>(
  path: string,
  body: unknown,
  { model, signal }: AiJsonOptions,
): Promise<TResponse> {
  const response = await requestApi(path, {
    method: 'POST',
    body,
    signal,
    headers: keyHeaders(tabKeyFor(model)),
  });
  return (await response.json()) as TResponse;
}

export async function* streamAiSse<TEvent extends { type: string }>(
  path: string,
  body: unknown,
  { model, signal, terminalEvents = DEFAULT_TERMINAL_EVENTS }: AiSseOptions,
): AsyncGenerator<TEvent, void> {
  const response = await requestApi(path, {
    method: 'POST',
    body,
    signal,
    headers: keyHeaders(tabKeyFor(model)),
  });
  if (!response.body) throw interruptedError();

  const parser = new SseParser();
  for await (const chunk of readStreamText(response.body, signal)) {
    for (const { data } of parser.push(chunk)) {
      const event = parseSseEvent<TEvent>(data);
      if (!event) continue;
      yield event;
      if (terminalEvents.has(event.type)) return;
    }
  }
  throw interruptedError();
}

async function* readStreamText(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): AsyncGenerator<string, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await withSilenceTimeout(reader.read(), SILENCE_LIMIT_MS);
      if (done) return;
      yield decoder.decode(value, { stream: true });
    }
  } catch {
    signal.throwIfAborted();
    throw interruptedError();
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

function withSilenceTimeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('timeout')), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function parseSseEvent<TEvent extends { type: string }>(data: string): TEvent | null {
  let parsed: { type?: unknown };
  try {
    parsed = JSON.parse(data) as { type?: unknown };
  } catch {
    throw interruptedError();
  }
  return typeof parsed?.type === 'string' ? (parsed as TEvent) : null;
}
