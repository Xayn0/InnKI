import { beforeEach, describe, expect, it } from 'vitest';
import { contentWith, textElement } from '../testFixtures';
import type { DocumentContent } from '../types';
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
