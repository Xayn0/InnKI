/** A stand-in for the InnKI API. Each test says what the assistant answers. */
import type { Page } from '@playwright/test';

/** Does not exist, so a request that is not stubbed fails instead of reaching a real server. */
export const API_URL = 'http://api.innki.test';

const HEADERS = { 'access-control-allow-origin': '*' };

/** The parts of an AgentRunRequest that the tests look at, see src/features/ai/protocol.ts. */
export interface RunRequest {
  version: number;
  instruction: string;
  answerStyle?: 'handwriting' | 'typed';
  history?: Array<{ role: string; text: string; changes?: object[] }>;
  canvas: {
    documentTitle: string;
    focus: 'selection' | 'viewport';
    scope?: 'visible' | 'document';
    moreSnapshots: object[];
    isComplete: boolean;
    regions: Array<{
      id: string;
      kind: string;
      image: number;
      rect: { x: number; y: number; width: number; height: number };
      selected: boolean;
      pending?: boolean;
      content?: string;
    }>;
    pdfText?: string;
  };
  notes?: Array<{
    title: string;
    kind: string;
    text?: string;
    snapshots: Array<{ imageBase64: string }>;
    isComplete: boolean;
  }>;
  library?: Array<{ id: string; title: string; folder?: string }>;
}

/** An AgentEvent. */
type RunEvent = { type: string } & Record<string, unknown>;

/**
 * Answers every run with the events from `answer`. Returns the requests that were made. Without a
 * `protocolVersion`, the server is one from before version 4, which did not name it.
 */
export async function stubAgent(
  page: Page,
  answer: (request: RunRequest) => RunEvent[],
  protocolVersion?: number,
): Promise<RunRequest[]> {
  const requests: RunRequest[] = [];
  await page.route(`${API_URL}/api/models`, (route) =>
    route.fulfill({ headers: HEADERS, json: { models: [], protocolVersion } }),
  );
  await page.route(`${API_URL}/api/agent/runs`, async (route) => {
    const request = route.request().postDataJSON() as RunRequest;
    requests.push(request);
    const frames = answer(request).map(
      (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
    );
    await route.fulfill({
      headers: HEADERS,
      contentType: 'text/event-stream',
      body: frames.join(''),
    });
  });
  return requests;
}

/** A complete run that makes the given proposals and then says `text`. */
export function run(text: string, ...proposals: object[]): RunEvent[] {
  return [
    { type: 'run.started', runId: 'run-1', model: { id: 'claude-opus-5-6', label: 'Claude' } },
    ...proposals.map((proposal) => ({ type: 'proposal', proposal })),
    { type: 'message.delta', text },
    { type: 'run.completed' },
  ];
}

/** Puts one clean block in the place of everything on the canvas. */
export function proposeCleanVersion({ canvas }: RunRequest): RunEvent[] {
  return run('', {
    id: 'clean',
    kind: 'replace',
    style: 'typed',
    regionIds: canvas.regions.map(({ id }) => id),
    title: 'Clean version',
    markdown: '$x^2 + 1$',
  });
}

/** Writes a summary in a new draft. */
export function proposeSummary(): RunEvent[] {
  return run('', {
    id: 'summary',
    kind: 'document',
    style: 'typed',
    title: 'Summary',
    sections: [
      { title: 'What it says', markdown: 'Two lines' },
      { title: 'Formula', markdown: '$$x^2 + 1$$' },
    ],
  });
}

/** Writes a handwritten summary in a new draft. */
export function proposeHandwrittenSummary(): RunEvent[] {
  return run('', {
    id: 'summary-hand',
    kind: 'document',
    style: 'handwriting',
    title: 'Handwritten summary',
    sections: [
      { title: 'What it says', markdown: 'Two lines' },
      { title: 'Formula', markdown: '$$x^2 + 1$$' },
    ],
  });
}
