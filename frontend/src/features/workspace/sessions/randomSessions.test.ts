/**
 * Several windows on two devices write into the same document, in a random order, while saves fail, arrive
 * without an answer or stay on their way, and windows close in the middle of it. In the end, the document
 * has to contain everything that somebody has written and nobody has erased or changed after seeing it,
 * and nothing that was erased.
 *
 * A failure names its seed. Run only that one to see what happened.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  AddElementsCommand,
  RemoveElementsCommand,
  UpdateElementsCommand,
  type CanvasElement,
} from '@/features/canvas';
import { createEmptyScene } from '@/features/canvas/model/types';
import { PersistenceError, type DocumentContent, type Repositories } from '@/services/persistence';
import { ContentSync } from '@/services/persistence/lib/ContentSync';
import { stroke } from '../testing/fixtures';
import { DocumentSession } from './DocumentSession';

const DOC = 'doc';
const RUNS = 400;
const STEPS = 40;
const DEVICES = ['laptop', 'tablet'];

/** The window that is doing something right now. Only one at a time ever does. */
const current = vi.hoisted(() => ({ page: '', device: '' }));

vi.mock('@/services/persistence/lib/pageId', () => ({
  get PAGE_ID() {
    return current.page;
  },
}));
// The account stands for the device: a window sees the notes of its own account only.
vi.mock('@/services/persistence', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/persistence')>()),
  getRepositories: () => ({ accountId: current.device }),
}));

interface Request {
  from: Window;
  /** What the server does when the request arrives, and then the answer. */
  run: () => () => void;
  fail: () => void;
}

interface Window {
  page: string;
  device: string;
  session: DocumentSession;
}

/** The same numbers for the same seed (mulberry32). */
function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Lets everything run that does not wait for the server. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
}

/** Every version of an element has a color of its own. A copy of another version counts as that one. */
const versionOf = ({ id, color }: CanvasElement & { color?: string }) =>
  `${id.split('~')[0]} ${color}`;

class Simulation {
  /** Versions that nobody has replaced or erased after seeing them. */
  private readonly written = new Set<string>();
  private readonly edited = new Set<string>();
  private readonly random: () => number;
  readonly windows: Window[] = [];
  private requests: Request[] = [];
  private stored: DocumentContent = { scene: createEmptyScene(), camera: null, thread: [] };
  private version = 0;
  private count = 0;

  constructor(seed: number) {
    this.random = createRandom(seed);
  }

  async run(steps: number): Promise<void> {
    for (let step = 0; step < steps; step += 1) await this.takeStep();
  }

  /** Everybody gets a connection, saves and leaves. Then every device looks at the document once more. */
  async finish(): Promise<void> {
    for (const window of [...this.windows]) await this.saveAndLeave(window);
    for (const device of DEVICES) await this.saveAndLeave(await this.open(device));
  }

  missing(): string[] {
    const found = new Set(Object.values(this.stored.scene.elements).map(versionOf));
    return [...this.written].filter((version) => !found.has(version));
  }

  /** What is there although it was erased. An edit beats a removal, so edited elements do not count. */
  returned(): string[] {
    const found = Object.values(this.stored.scene.elements).map(versionOf);
    return found.filter((version) => !this.written.has(version) && !this.edited.has(version));
  }

  private async takeStep(): Promise<void> {
    const window = this.pick(this.windows);
    const chance = this.random();
    if (!window || (chance < 0.06 && this.windows.length < 3)) {
      await this.open(this.pick(DEVICES) ?? '');
    } else if (chance < 0.2) this.draw(window);
    else if (chance < 0.27) this.erase(window);
    else if (chance < 0.4) this.edit(window);
    else if (chance < 0.6) this.act(window, () => void window.session.flush());
    else if (chance < 0.7) this.hide(window);
    else if (chance < 0.76) await this.close(window);
    else {
      const request = this.pick(this.requests);
      if (request) await this.answer(request, this.random());
    }
    await settle();
  }

  private pick<T>(items: T[]): T | undefined {
    return items[Math.floor(this.random() * items.length)];
  }

  private act<T>({ page, device }: Pick<Window, 'page' | 'device'>, action: () => T): T {
    Object.assign(current, { page, device });
    return action();
  }

  private async open(device: string): Promise<Window> {
    this.count += 1;
    const window = { page: `page${this.count}`, device } as Window;
    const sync = new ContentSync({
      read: () => Promise.resolve({ content: this.stored, version: this.version }),
      write: (_, content, expected) => this.send(window, content, expected),
    });
    const repositories = {
      mode: 'cloud',
      accountId: device,
      workspace: {
        loadContent: (id: string) => sync.load(id),
        saveContent: (id: string, content: DocumentContent) => sync.save(id, content),
      },
    } as Repositories;
    window.session = await this.act(window, () =>
      DocumentSession.load(DOC, repositories, () => {}),
    );
    this.windows.push(window);
    return window;
  }

  private send(from: Window, content: DocumentContent, expected: unknown) {
    const sent = structuredClone(content);
    return new Promise<number | null>((resolve, reject) => {
      const run = () => {
        const isCurrent = expected === this.version;
        if (isCurrent) {
          this.stored = sent;
          this.version += 1;
        }
        const version = isCurrent ? this.version : null;
        return () => resolve(version);
      };
      const fail = () => reject(new PersistenceError('network', 'You are offline.'));
      this.requests.push({ from, run, fail });
    });
  }

  /** Most saves work. Some never arrive, and for some only the answer gets lost. */
  private async answer(request: Request, luck: number): Promise<void> {
    this.requests = this.requests.filter((other) => other !== request);
    this.act(request.from, () => {
      if (luck < 0.2) return request.fail();
      const answer = request.run();
      if (luck < 0.4) request.fail();
      else answer();
    });
    await settle();
  }

  private draw(window: Window): void {
    this.count += 1;
    const element = { ...stroke(`stroke${this.count}`), color: `color${this.count}` };
    this.written.add(versionOf(element));
    this.act(window, () =>
      window.session.scene.getState().execute(new AddElementsCommand([element])),
    );
  }

  private erase({ session }: Window): void {
    const { scene, execute } = session.scene.getState();
    const element = this.pick(Object.values(scene.elements));
    if (!element) return;
    this.written.delete(versionOf(element));
    execute(RemoveElementsCommand.fromScene(scene, [element.id]));
  }

  private edit({ session }: Window): void {
    const { scene, execute } = session.scene.getState();
    const element = this.pick(Object.values(scene.elements));
    if (element?.type !== 'stroke') return;
    this.count += 1;
    const edited = { ...element, color: `color${this.count}` };
    for (const version of [element, edited].map(versionOf)) this.edited.add(version);
    this.written.delete(versionOf(element));
    this.written.add(versionOf(edited));
    execute(UpdateElementsCommand.fromScene(scene, [edited]));
  }

  /** What the app does when the page is hidden or closes, see saveBeforeLeaving. */
  private hide(window: Window): void {
    this.act(window, () => {
      window.session.noteUnsaved();
      void window.session.flush();
    });
  }

  /** What is on its way may still arrive, but nobody hears of it. */
  private async close(window: Window): Promise<void> {
    this.hide(window);
    await settle();
    this.leave(window);
    for (const request of this.requests.filter(({ from }) => from === window)) {
      if (this.random() < 0.5) request.run();
    }
    this.requests = this.requests.filter(({ from }) => from !== window);
  }

  private async saveAndLeave(window: Window): Promise<void> {
    do {
      this.act(window, () => void window.session.flush());
      await settle();
      for (const request of this.requests.filter(({ from }) => from === window)) {
        await this.answer(request, 1);
      }
    } while (this.act(window, () => window.session.hasUnsavedWork()));
    this.leave(window);
  }

  private leave(window: Window): void {
    window.session.dispose();
    this.windows.splice(this.windows.indexOf(window), 1);
  }
}

beforeEach(() => {
  localStorage.clear();
  // Saves happen when the test asks for them, and not by themselves in the meantime.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps everything that was written, whatever happens to windows and saves', async () => {
  for (let seed = 1; seed <= RUNS; seed += 1) {
    localStorage.clear();
    const simulation = new Simulation(seed);
    const held = () => simulation.windows.map(({ page }) => ({ name: `innki.page.${page}` }));
    vi.stubGlobal('navigator', { locks: { query: async () => ({ held: held() }) } });
    await simulation.run(STEPS);
    await simulation.finish();
    expect(simulation.missing(), `lost with seed ${seed}`).toEqual([]);
    expect(simulation.returned(), `back with seed ${seed}`).toEqual([]);
    expect(localStorage, `notes left with seed ${seed}`).toHaveLength(0);
  }
});
