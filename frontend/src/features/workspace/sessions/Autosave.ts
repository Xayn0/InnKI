export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'failed';

export interface AutosaveOptions {
  pauseMs: number;
  save: () => Promise<void>;

  isBusy?: () => boolean;

  onStatusChange: (status: SaveStatus, error?: unknown) => void;
}

const MAX_WAIT_MS = 10_000;
const BUSY_RETRY_MS = 100;
const FIRST_RETRY_MS = 3000;
const MAX_RETRY_MS = 60_000;

export class Autosave {
  private readonly options: AutosaveOptions;
  private status: SaveStatus = 'saved';

  private isDirty = false;
  private isStopped = false;
  private firstChangeAt: number | null = null;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private running: Promise<boolean> | null = null;

  constructor(options: AutosaveOptions) {
    this.options = options;
  }

  contentChanged(): void {
    if (this.isStopped) return;
    this.isDirty = true;
    if (this.running) return;

    if (this.status === 'failed') return;
    this.setStatus('unsaved');
    this.scheduleAfterPause();
  }

  viewChanged(): void {
    if (!this.isStopped) this.isDirty = true;
  }

  async flush(): Promise<boolean> {
    while (this.running || this.isDirty) {
      const succeeded = await (this.running ?? this.start());
      if (!succeeded) return false;
    }
    return true;
  }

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
