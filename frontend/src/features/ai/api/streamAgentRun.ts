/** Starts an agent run and yields its events as they arrive. */
import {
  USER_API_KEY_HEADER,
  USER_PROVIDER_HEADER,
  type AgentEvent,
  type AgentEventType,
  type AgentRunRequest,
  type ProviderId,
} from '../protocol';
import { interruptedError } from './AssistantError';
import { requestApi } from './requestApi';
import { SseParser } from './SseParser';

/** A key that lives in this tab only and is sent along with each run. */
export interface OwnKey {
  provider: ProviderId;
  apiKey: string;
}

export interface RunOptions {
  signal: AbortSignal;
  ownKey: OwnKey | null;
}

/** The server pings every 15 seconds, so this much silence means that the connection is dead. */
const SILENCE_LIMIT_MS = 45_000;

const EVENT_TYPES: Record<AgentEventType, true> = {
  'run.started': true,
  'message.delta': true,
  activity: true,
  proposal: true,
  'run.completed': true,
  'run.failed': true,
};

/**
 * The last event is always `run.completed` or `run.failed`. If the stream ends without either,
 * this throws an AssistantError. Aborting makes it throw the signal's reason.
 */
export async function* streamAgentRun(
  request: AgentRunRequest,
  { signal, ownKey }: RunOptions,
): AsyncGenerator<AgentEvent, void> {
  const response = await requestApi('/api/agent/runs', {
    method: 'POST',
    body: request,
    signal,
    headers: ownKey
      ? { [USER_PROVIDER_HEADER]: ownKey.provider, [USER_API_KEY_HEADER]: ownKey.apiKey }
      : undefined,
  });
  if (!response.body) throw interruptedError();

  const parser = new SseParser();
  for await (const chunk of readText(response.body, signal)) {
    for (const { data } of parser.push(chunk)) {
      const event = parseEvent(data);
      if (!event) continue;
      yield event;
      if (event.type === 'run.completed' || event.type === 'run.failed') return;
    }
  }
  throw interruptedError();
}

/** Decodes the body piece by piece. Leaving the loop early closes the connection. */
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
    // Rejects when the stream already failed, which was handled above.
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

/** Null for event types this version of the app does not know, so the server can add some. */
function parseEvent(data: string): AgentEvent | null {
  let value: { type?: unknown };
  try {
    value = JSON.parse(data) as { type?: unknown };
  } catch {
    throw interruptedError();
  }
  const isKnown = typeof value?.type === 'string' && value.type in EVENT_TYPES;
  // Both sides are built from the same protocol, so the type decides the shape.
  return isKnown ? (value as AgentEvent) : null;
}
