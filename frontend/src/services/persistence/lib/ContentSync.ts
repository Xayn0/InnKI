import type { DocumentContent } from '../types';
import { mergeContent } from './mergeContent';
import { includesSave, keepSaveMarks } from './saveMarks';

export type ContentVersion = string | number;

export interface VersionedContent {
  content: DocumentContent;
  version: ContentVersion;
}

export interface ContentBackend {
  read(id: string): Promise<VersionedContent>;

  write(
    id: string,
    content: DocumentContent,
    expected: ContentVersion,
  ): Promise<ContentVersion | null>;
}

interface KnownContent extends VersionedContent {
  seen: DocumentContent;

  unconfirmed: DocumentContent[];
}

interface WaitingSave {
  content: DocumentContent;
  done: Promise<void>;
}

export class ContentSync {
  private readonly backend: ContentBackend;
  private readonly known = new Map<string, KnownContent>();
  private readonly waitingSaves = new Map<string, WaitingSave>();

  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(backend: ContentBackend) {
    this.backend = backend;
  }

  created(id: string, { content, version }: VersionedContent): void {
    this.known.set(id, { content, version, seen: content, unconfirmed: [] });
  }

  load(id: string): Promise<DocumentContent> {
    return this.enqueue(id, async () => (await this.fetch(id)).content);
  }

  save(id: string, content: DocumentContent): Promise<void> {
    const waiting = this.waitingSaves.get(id);
    if (waiting) {
      waiting.content = content;
      return waiting.done;
    }

    const save: WaitingSave = {
      content,
      done: this.enqueue(id, () => {
        this.waitingSaves.delete(id);
        return this.write(id, save.content);
      }),
    };
    this.waitingSaves.set(id, save);
    return save.done;
  }

  remove(id: string, task: () => Promise<void>): Promise<void> {
    return this.enqueue(id, async () => {
      await task();
      this.known.delete(id);
    });
  }

  private async fetch(id: string): Promise<KnownContent> {
    const stored = await this.backend.read(id);
    const known = { ...stored, seen: stored.content, unconfirmed: [] };
    this.known.set(id, known);
    return known;
  }

  private async write(id: string, mine: DocumentContent): Promise<void> {
    const { unconfirmed, ...last } = this.known.get(id) ?? (await this.fetch(id));
    let known: KnownContent = { ...last, unconfirmed: [...unconfirmed, mine] };
    for (;;) {
      this.known.set(id, known);
      const isAlone = known.seen === known.content;
      const content = keepSaveMarks(mergeContent(known.seen, mine, known.content), known.content);
      const version = await this.backend.write(id, content, known.version);
      if (version !== null) {
        this.known.set(id, { content, version, seen: isAlone ? content : mine, unconfirmed: [] });
        return;
      }
      const stored = await this.backend.read(id);
      const arrived = known.unconfirmed.findLast(({ saves }) =>
        saves?.every((mark) => includesSave(stored.content, mark)),
      );
      known = { ...known, ...stored, seen: arrived ?? known.seen };
    }
  }

  private enqueue<T>(id: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(id) ?? Promise.resolve();

    const result = previous.then(task, task);
    this.tails.set(id, result);
    return result;
  }
}
