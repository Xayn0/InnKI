/**
 * Loads and saves document content without losing updates. Both repositories use it and only
 * supply the storage-specific `ContentBackend`.
 *
 *   - Operations on one document run one after the other, so a slow save can never land after a
 *     newer one, and a reopened document always includes the save that was still running.
 *   - Saves that pile up behind a running one collapse into the latest.
 *   - Writes are conditional on the stored version. If another tab or device saved in between,
 *     both sets of changes are merged instead of one replacing the other.
 *   - A save whose answer got lost may have arrived. Its mark tells (see saveMarks.ts), so that it is
 *     not taken for the change of somebody else.
 */
import type { DocumentContent } from '../types';
import { mergeContent } from './mergeContent';
import { includesSave, keepSaveMarks } from './saveMarks';

/** Changes with every write of a document. Only ever compared for equality. */
export type ContentVersion = string | number;

export interface VersionedContent {
  content: DocumentContent;
  version: ContentVersion;
}

export interface ContentBackend {
  /** Throws a `not-found` PersistenceError when the document does not exist. */
  read(id: string): Promise<VersionedContent>;
  /** Writes only if `expected` is still the stored version. Returns null if it is not. */
  write(
    id: string,
    content: DocumentContent,
    expected: ContentVersion,
  ): Promise<ContentVersion | null>;
}

/** What we know about a stored document. */
interface KnownContent extends VersionedContent {
  /** What the caller holds: the content it last loaded or saved. Differs from `content` only
   *  after a merge, because the caller does not learn about the merged-in changes. */
  seen: DocumentContent;
  /** Saves that were sent since `seen` and not confirmed. */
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
  /** The last scheduled operation of each document. */
  private readonly tails = new Map<string, Promise<unknown>>();

  constructor(backend: ContentBackend) {
    this.backend = backend;
  }

  /** Registers a document this client just created, so its first save needs no extra read. */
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

  /** Runs `task`, which deletes the document, once pending saves have settled. */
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
    // An earlier failure was already reported to its own caller and must not block this task.
    const result = previous.then(task, task);
    this.tails.set(id, result);
    return result;
  }
}
