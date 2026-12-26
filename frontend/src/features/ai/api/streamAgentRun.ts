import type { AgentEvent, AgentEventType, AgentRunRequest } from '../protocol';
import { keyHeaders, type OwnKey } from './accountApi';
import { interruptedError } from './AssistantError';
import { requestApi } from './requestApi';
import { SseParser } from './SseParser';

export interface RunOptions {
  signal: AbortSignal;

  ownKey: OwnKey | null;
}

const LAST_EVENTS: ReadonlySet<AgentEventType> = new Set([
  'run.completed',
  'run.failed',
  'notes.requested',
]);

const SILENCE_LIMIT_MS = 45_000;

const EVENT_TYPES: Record<AgentEventType, true> = {
  'run.started': true,
  'message.delta': true,
  activity: true,
  proposal: true,
  'notes.requested': true,
  'run.completed': true,
  'run.failed': true,
};

export async function* streamAgentRun(
  request: AgentRunRequest,
  { signal, ownKey }: RunOptions,
): AsyncGenerator<AgentEvent, void> {
  const response = await requestApi('/api/agent/runs', {
    method: 'POST',
    body: request,
    signal,
    headers: keyHeaders(ownKey),
  });
  if (!response.body) throw interruptedError();

  const parser = new SseParser();
  for await (const chunk of readText(response.body, signal)) {
    for (const { data } of parser.push(chunk)) {
      const event = parseEvent(data);
      if (!event) continue;
      yield event;
      if (LAST_EVENTS.has(event.type)) return;
    }
  }
  throw interruptedError();
}

async function* readText(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): AsyncGenerator<string, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await withTimeout(reader.read(), SILENCE_LIMIT_MS);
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

function withTimeout<T>(promise: Promise<T>, milliseconds: number): Promise<T> {
  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('timeout')), milliseconds);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function parseEvent(data: string): AgentEvent | null {
  let value: { type?: unknown };
  try {
    value = JSON.parse(data) as { type?: unknown };
  } catch {
    throw interruptedError();
  }
  const isKnown = typeof value?.type === 'string' && value.type in EVENT_TYPES;

  return isKnown ? (value as AgentEvent) : null;
}
