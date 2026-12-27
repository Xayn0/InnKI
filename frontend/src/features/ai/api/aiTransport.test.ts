import { afterEach, describe, expect, it, vi } from 'vitest';
import { ownModelId, USER_API_KEY_HEADER, USER_PROVIDER_HEADER } from '../protocol';
import { useConnectionStore } from '../state/connectionStore';
import { postAiJson, streamAiSse } from './aiTransport';

const requestApi = vi.hoisted(() => vi.fn());
vi.mock('./requestApi', () => ({ requestApi }));

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

afterEach(() => {
  requestApi.mockReset();
  useConnectionStore.setState({ stored: [], tabKeys: {} });
});

describe('aiTransport', () => {
  it('posts JSON with BYOK headers resolved from tab keys', async () => {
    useConnectionStore.setState({
      stored: [],
      tabKeys: {
        openai: { provider: 'openai', apiKey: 'sk-test' },
      },
    });
    requestApi.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const model = ownModelId('openai', 'gpt-4o-mini');
    const result = await postAiJson<{ ok: boolean }>('/api/study/review', { model }, { model });

    expect(result).toEqual({ ok: true });
    expect(requestApi).toHaveBeenCalledWith('/api/study/review', {
      method: 'POST',
      body: { model },
      signal: undefined,
      headers: {
        [USER_PROVIDER_HEADER]: 'openai',
        [USER_API_KEY_HEADER]: 'sk-test',
      },
    });
  });

  it('streams SSE events until a terminal event', async () => {
    requestApi.mockResolvedValue(
      sseResponse([
        'event: message.delta\ndata: {"type":"message.delta","text":"Hello "}\n\n',
        'event: message.delta\ndata: {"type":"message.delta","text":"world"}\n\n',
        'event: run.completed\ndata: {"type":"run.completed","text":"Hello world"}\n\n',
      ]),
    );

    const controller = new AbortController();
    const events: Array<{ type: string; text?: string }> = [];
    for await (const event of streamAiSse<{ type: string; text?: string }>(
      '/api/study/chat',
      { message: 'hi' },
      { model: 'auto', signal: controller.signal },
    )) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: 'message.delta', text: 'Hello ' },
      { type: 'message.delta', text: 'world' },
      { type: 'run.completed', text: 'Hello world' },
    ]);
  });
});
