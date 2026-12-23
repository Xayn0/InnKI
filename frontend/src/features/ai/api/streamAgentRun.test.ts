import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent, AgentRunRequest } from '../protocol';
import type { OwnKey } from './accountApi';
import { streamAgentRun } from './streamAgentRun';

vi.mock('@/features/auth', () => ({ getAccessToken: async () => null }));

const REQUEST = { instruction: 'hi' } as AgentRunRequest;

const sse = (event: object) => `data: ${JSON.stringify(event)}\n\n`;
const DELTA: AgentEvent = { type: 'message.delta', text: 'naïve ∑' };
const COMPLETED: AgentEvent = { type: 'run.completed' };

function respondWith(body: BodyInit | null, init?: ResponseInit) {
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(body, init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** A body that delivers the text in pieces of a few bytes, cutting through characters. */
function inPieces(text: string, size = 3): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}

async function collect(signal = new AbortController().signal, ownKey: OwnKey | null = null) {
  const events: AgentEvent[] = [];
  for await (const event of streamAgentRun(REQUEST, { signal, ownKey })) events.push(event);
  return events;
}

afterEach(() => vi.unstubAllGlobals());

describe('streamAgentRun', () => {
  it('yields events whose bytes arrive in small pieces', async () => {
    respondWith(inPieces(sse(DELTA) + sse(COMPLETED)));
    expect(await collect()).toEqual([DELTA, COMPLETED]);
  });

  it('ignores event types it does not know', async () => {
    respondWith(sse({ type: 'run.future' }) + sse(COMPLETED));
    expect(await collect()).toEqual([COMPLETED]);
  });

  it('fails when the stream ends before the run does', async () => {
    respondWith(sse(DELTA));
    await expect(collect()).rejects.toMatchObject({ code: 'interrupted' });
  });

  it('passes on the error of the server when no stream starts', async () => {
    const error = { code: 'invalid_request', message: 'The snapshot is not valid.' };
    respondWith(JSON.stringify({ error }), { status: 422 });
    await expect(collect()).rejects.toMatchObject(error);
  });

  it('explains errors that do not come from the backend itself', async () => {
    respondWith('<html>Bad gateway</html>', { status: 502 });
    await expect(collect()).rejects.toMatchObject({ code: 'server_error' });
  });

  it('tells being offline from an unreachable server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(collect()).rejects.toMatchObject({ code: 'unreachable' });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(collect()).rejects.toMatchObject({ code: 'offline' });
  });

  it('stops with the abort reason in the middle of a stream', async () => {
    const controller = new AbortController();
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new TextEncoder().encode(sse(DELTA)));
        controller.signal.addEventListener('abort', () => stream.error(controller.signal.reason));
      },
    });
    respondWith(body);
    const events = streamAgentRun(REQUEST, { signal: controller.signal, ownKey: null });
    expect((await events.next()).value).toEqual(DELTA);
    controller.abort();
    await expect(events.next()).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sends a key from this tab in the headers, not in the body', async () => {
    const fetchMock = respondWith(sse(COMPLETED));
    await collect(undefined, { provider: 'openrouter', apiKey: 'sk-or-test' });
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.headers).toMatchObject({
      'X-InnKI-Provider': 'openrouter',
      'X-InnKI-Api-Key': 'sk-or-test',
    });
    expect(init?.body).not.toContain('sk-or-test');
  });
});
