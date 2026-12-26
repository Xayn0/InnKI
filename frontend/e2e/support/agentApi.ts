import type { Page } from '@playwright/test';

export const API_URL = 'http://api.innki.test';

const HEADERS = { 'access-control-allow-origin': '*' };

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

type RunEvent = { type: string } & Record<string, unknown>;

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

export function run(text: string, ...proposals: object[]): RunEvent[] {
  return [
    { type: 'run.started', runId: 'run-1', model: { id: 'claude-opus-5-6', label: 'Claude' } },
    ...proposals.map((proposal) => ({ type: 'proposal', proposal })),
    { type: 'message.delta', text },
    { type: 'run.completed' },
  ];
}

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
