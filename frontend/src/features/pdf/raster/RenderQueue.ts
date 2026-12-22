/**
 * Schedules background renders: a few at a time, dropping those nobody waits for any more.
 *
 * Canvases do not announce what scrolled out of view. They only ask again, on every redraw, for
 * what is in view. So a job is stale when canvases kept drawing but stopped asking for it. While
 * nothing is redrawn, nothing goes stale, however long a render takes.
 */
import type { RasterElement } from '@/features/canvas';
import { releaseRaster, type Raster } from './raster';

export interface RenderRequest {
  /** Identifies the source bitmap. There is at most one job per key; a new width replaces it. */
  key: string;
  element: RasterElement;
  width: number;
}

export interface RenderQueueOptions {
  render(request: RenderRequest, signal: AbortSignal): Promise<Raster>;
  onRendered(request: RenderRequest, raster: Raster): void;
  /** Stale jobs were dropped and the queue is empty: a canvas that still needs them may ask again. */
  onDropped(): void;
}

interface Job extends RenderRequest {
  requestedAt: number;
  /** Not started before this time (performance.now). */
  startAt: number;
  /** Set while the job is rendering. */
  controller: AbortController | null;
}

interface Failure {
  attempts: number;
  retryAt: number;
}

const CONCURRENCY = 2;
/** Sharpening waits for this pause, so a pinch does not render every zoom level on the way. */
const SETTLE_MS = 120;
const STALE_MS = 300;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;

export class RenderQueue {
  private readonly jobs = new Map<string, Job>();
  private readonly failures = new Map<string, Failure>();
  private readonly options: RenderQueueOptions;
  private lastRedrawAt = 0;
  private hasDropped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: RenderQueueOptions) {
    this.options = options;
  }

  /** Call whenever a canvas draws a raster element, whether or not it needs a render. */
  noteRedraw(): void {
    this.lastRedrawAt = performance.now();
  }

  /** Queue a render, or confirm that a queued one is still wanted. */
  request(request: RenderRequest, { hasFallback }: { hasFallback: boolean }): void {
    const now = performance.now();
    const failure = this.failures.get(request.key);
    if (failure && failure.attempts >= MAX_ATTEMPTS) return;

    const existing = this.jobs.get(request.key);
    if (existing?.width === request.width) {
      existing.requestedAt = now;
      return;
    }
    if (existing) this.cancel(existing);
    const settledAt = hasFallback ? now + SETTLE_MS : now;
    this.jobs.set(request.key, {
      ...request,
      requestedAt: now,
      startAt: Math.max(settledAt, failure?.retryAt ?? 0),
      controller: null,
    });
    this.schedule();
  }

  /** Give sources that failed too often another chance, for example after coming back online. */
  forgetFailures(): void {
    this.failures.clear();
  }

  /** Starts jobs in a later task, so that a redraw can first confirm everything it still needs. */
  private schedule(delay = 0): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), delay);
  }

  private run(): void {
    this.dropStaleJobs();
    const now = performance.now();
    const jobs = [...this.jobs.values()];
    const waiting = jobs.filter((job) => !job.controller).sort((a, b) => a.startAt - b.startAt);
    const freeSlots = CONCURRENCY - (jobs.length - waiting.length);

    for (const job of waiting.slice(0, freeSlots)) {
      if (job.startAt > now) {
        this.schedule(job.startAt - now);
        return;
      }
      void this.start(job);
    }
  }

  private dropStaleJobs(): void {
    for (const job of this.jobs.values()) {
      if (this.lastRedrawAt - job.requestedAt <= STALE_MS) continue;
      this.cancel(job);
      this.hasDropped = true;
    }
    if (this.hasDropped && this.jobs.size === 0) {
      this.hasDropped = false;
      this.options.onDropped();
    }
  }

  private cancel(job: Job): void {
    this.jobs.delete(job.key);
    job.controller?.abort();
  }

  private async start(job: Job): Promise<void> {
    const controller = new AbortController();
    job.controller = controller;
    let raster: Raster;
    try {
      raster = await this.options.render(job, controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      this.handleFailure(job, error);
      this.schedule();
      return;
    }
    if (controller.signal.aborted) {
      releaseRaster(raster);
      return;
    }
    this.jobs.delete(job.key);
    this.failures.delete(job.key);
    this.schedule();
    this.options.onRendered(job, raster);
  }

  private handleFailure(job: Job, error: unknown): void {
    const attempts = (this.failures.get(job.key)?.attempts ?? 0) + 1;
    const retryAt = performance.now() + RETRY_DELAY_MS * attempts;
    this.failures.set(job.key, { attempts, retryAt });
    if (attempts < MAX_ATTEMPTS) {
      job.startAt = retryAt;
      job.controller = null;
    } else {
      this.jobs.delete(job.key);
      console.error(`Could not render ${job.element.type} after ${attempts} attempts`, error);
    }
  }
}
