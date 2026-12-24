import { beforeEach, describe, expect, it } from 'vitest';
import { contentWith, textElement } from '../testFixtures';
import type { DocumentContent } from '../types';
import { nextSaveMark } from './saveMarks';
import {
  ContentSync,
  type ContentBackend,
  type ContentVersion,
  type VersionedContent,
} from './ContentSync';

const ID = 'document';

/** An in-memory document whose writes wait until the test calls `settle`. */
class SlowBackend implements ContentBackend {
  stored: VersionedContent = { content: contentWith([]), version: 1 };
  written: string[][] = [];
  failNextWrite = false;
  /** The next write is stored, but the connection drops before the answer. */
  loseNextAnswer = false;
  private blockedWrites: Array<() => void> = [];

  async read(): Promise<VersionedContent> {
    return this.stored;
  }

  async write(_id: string, content: DocumentContent, expected: ContentVersion) {
    await new Promise<void>((resolve) => this.blockedWrites.push(resolve));
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new Error('offline');
    }
    if (this.stored.version !== expected) return null;
    this.stored = { content, version: Number(expected) + 1 };
    this.written.push(content.scene.order);
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new Error('offline');
    }
    return this.stored.version;
  }

  /** Lets writes through one by one until all given operations have finished. */
  async settle(...operations: Array<Promise<unknown>>): Promise<void> {
    let settled = false;
    void Promise.allSettled(operations).then(() => (settled = true));
    while (!settled) {
      this.blockedWrites.shift()?.();
      await nextTask();
    }
  }
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}

function draft(...ids: string[]): DocumentContent {
  return contentWith(ids.map((id) => textElement(id)));
}

/** As an open document saves it. */
function marked(...ids: string[]): DocumentContent {
  return { ...draft(...ids), saves: [nextSaveMark()] };
}

let backend: SlowBackend;
let sync: ContentSync;

beforeEach(async () => {
  backend = new SlowBackend();
  sync = new ContentSync(backend);
  await sync.load(ID);
});

describe('ContentSync', () => {
  it('writes overlapping saves in order and skips superseded ones', async () => {
    const first = sync.save(ID, draft('a'));
    await nextTask(); // The first write is now running.
    const second = sync.save(ID, draft('a', 'b'));
    const third = sync.save(ID, draft('a', 'b', 'c'));
    await backend.settle(first, second, third);

    expect(backend.written).toEqual([['a'], ['a', 'b', 'c']]);
  });

  it('includes a save that is still running when the document is loaded again', async () => {
    const saving = sync.save(ID, draft('a'));
    const loading = sync.load(ID);
    await backend.settle(saving, loading);

    expect((await loading).scene.order).toEqual(['a']);
  });

  it('merges what another client saved in between, also on the following saves', async () => {
    backend.stored = { content: draft('theirs'), version: 7 };
    await backend.settle(sync.save(ID, draft('mine')));
    expect(backend.stored.content.scene.order).toEqual(['mine', 'theirs']);

    // This client still does not show "theirs". That must not count as deleting it.
    await backend.settle(sync.save(ID, draft('mine', 'more')));
    expect(backend.stored.content.scene.order).toEqual(['mine', 'more', 'theirs']);
  });

  it('reports a failed save and saves normally afterwards', async () => {
    backend.failNextWrite = true;
    const failing = sync.save(ID, draft('a'));
    await backend.settle(failing);
    await expect(failing).rejects.toThrow('offline');

    await backend.settle(sync.save(ID, draft('a', 'b')));
    expect(backend.stored.content.scene.order).toEqual(['a', 'b']);
  });
});

describe('a save whose answer is lost', () => {
  beforeEach(async () => {
    await backend.settle(sync.save(ID, marked('first')));
    backend.loseNextAnswer = true;
    const lost = sync.save(ID, marked('first', 'second'));
    await backend.settle(lost);
    await expect(lost).rejects.toThrow('offline');
    expect(backend.stored.content.scene.order).toEqual(['first', 'second']);
  });

  it('does not bring back what was undone after it', async () => {
    await backend.settle(sync.save(ID, marked('first')));
    expect(backend.stored.content.scene.order).toEqual(['first']);
  });

  it('does not bring back what was undone after it, also when others save as well', async () => {
    const { content, version } = backend.stored;
    const elsewhere = { ...draft('first', 'second', 'theirs'), saves: content.saves };
    backend.stored = { content: elsewhere, version: Number(version) + 1 };
    backend.loseNextAnswer = true;
    const lost = sync.save(ID, marked('first', 'second', 'third'));
    await backend.settle(lost);
    await expect(lost).rejects.toThrow('offline');

    await backend.settle(sync.save(ID, marked('first', 'second')));
    expect(backend.stored.content.scene.order).toEqual(['first', 'second', 'theirs']);
  });

  it('does not bring back what was erased elsewhere after it', async () => {
    const { content, version } = backend.stored;
    const elsewhere = { ...draft('first', 'theirs'), saves: content.saves };
    backend.stored = { content: elsewhere, version: Number(version) + 1 };
    await backend.settle(sync.save(ID, marked('first', 'second', 'third')));
    expect(backend.stored.content.scene.order).toEqual(['first', 'third', 'theirs']);
  });

  it('still counts as unsaved when it never arrived', async () => {
    backend.failNextWrite = true;
    const failing = sync.save(ID, marked('first', 'second', 'third'));
    await backend.settle(failing);
    await expect(failing).rejects.toThrow('offline');
    await backend.settle(sync.save(ID, marked('first', 'second', 'third')));
    expect(backend.stored.content.scene.order).toEqual(['first', 'second', 'third']);
  });
});

it('remembers which pages have saved a document, also when an old version saves without a mark', async () => {
  await backend.settle(sync.save(ID, marked('a')));
  const { saves } = backend.stored.content;
  expect(saves).toHaveLength(1);
  await backend.settle(sync.save(ID, draft('a', 'b')));
  expect(backend.stored.content.saves).toEqual(saves);
});
