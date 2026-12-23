/**
 * Decides when to save. It knows nothing about documents: it gets a `save` function and is told
 * when something changed.
 *
 *   - Saves wait for a short pause in the changes, but not forever if there is none.
 *   - Even then they wait for a moment in which nobody is writing, because a save of a large document
 *     would make the pen stutter.
 *   - Two saves never overlap. Changes made during a save are picked up by the next one.
 *   - A failed save is retried with growing delays until it succeeds.
 */

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'failed';

export interface AutosaveOptions {
  /** How long the changes have to pause before they are saved. */
  pauseMs: number;
  save: () => Promise<void>;
  /** Whether a save would disturb the user right now. */
  isBusy?: () => boolean;
  /** Called on every status change; `error` comes with `failed`. */
  onStatusChange: (status: SaveStatus, error?: unknown) => void;
}

/** Someone who writes without pausing still gets a save this often. */
const MAX_WAIT_MS = 10_000;
const BUSY_RETRY_MS = 100;
const FIRST_RETRY_MS = 3000;
const MAX_RETRY_MS = 60_000;

export class Autosave {
  private readonly options: AutosaveOptions;
  private status: SaveStatus = 'saved';
  /** Something changed since the last save started. */
  private isDirty = false;
  private isStopped = false;
  private firstChangeAt: number | null = null;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The save in progress; resolves to whether it succeeded, never rejects. */
  private running: Promise<boolean> | null = null;

  constructor(options: AutosaveOptions) {
    this.options = options;
  }

  /** The content changed: save it soon. */
  contentChanged(): void {
    if (this.isStopped) return;
    this.isDirty = true;
    if (this.running) return;
    // A retry is already scheduled and will include this change.
    if (this.status === 'failed') return;
    this.setStatus('unsaved');
    this.scheduleAfterPause();
  }

  /**
   * Something changed that is not worth a save of its own, such as the scroll position. It is
   * stored along with the next save or flush.
   */
  viewChanged(): void {
    if (!this.isStopped) this.isDirty = true;
  }

  /** Saves everything now. Resolves to false if that failed; a retry is then scheduled. */
  async flush(): Promise<boolean> {
    while (this.running || this.isDirty) {
      const succeeded = await (this.running ?? this.start());
      if (!succeeded) return false;
    }
    return true;
  }

  /** Stops saving for good and drops unsaved changes. */
  stop(): void {
    this.isStopped = true;
    this.isDirty = false;
    clearTimeout(this.timer);
  }

  private start(): Promise<boolean> {
    clearTimeout(this.timer);
    this.firstChangeAt = null;
    this.running = this.attempt().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async attempt(): Promise<boolean> {
    this.isDirty = false;
    this.setStatus('saving');
    try {
      await this.options.save();
    } catch (error) {
      if (this.isStopped) return true;
      this.isDirty = true;
      const delay = Math.min(FIRST_RETRY_MS * 2 ** this.failures, MAX_RETRY_MS);
      this.failures += 1;
      this.schedule(delay);
      this.setStatus('failed', error);
      return false;
    }
    if (this.isStopped) return true;
    this.failures = 0;
    if (this.isDirty) this.scheduleAfterPause();
    this.setStatus(this.isDirty ? 'unsaved' : 'saved');
    return true;
  }

  private scheduleAfterPause(): void {
    const now = Date.now();
    this.firstChangeAt ??= now;
    this.schedule(Math.min(this.options.pauseMs, this.firstChangeAt + MAX_WAIT_MS - now));
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.options.isBusy?.()) this.schedule(BUSY_RETRY_MS);
      else void this.start();
    }, delay);
  }

  private setStatus(status: SaveStatus, error?: unknown): void {
    if (status === this.status && status !== 'failed') return;
    this.status = status;
    this.options.onStatusChange(status, error);
  }
}
