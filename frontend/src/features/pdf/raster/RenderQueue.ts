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

export interface RenderQueueOptions<Request extends RenderRequest> {
  render(request: Request, signal: AbortSignal): Promise<Raster>;
  onRendered(request: Request, raster: Raster): void;
  /** A source failed too often. It is not tried again until `forgetFailures`. */
  onGivenUp(): void;
  /** Stale jobs were dropped and the queue is empty: a canvas that still needs them may ask again. */
  onDropped(): void;
}

interface Job<Request> {
  request: Request;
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
/** Work that has not started is dropped sooner, so that a pan or pinch leaves no backlog. */
const WAITING_STALE_MS = 50;
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1000;

export class RenderQueue<Request extends RenderRequest> {
  private readonly jobs = new Map<string, Job<Request>>();
  private readonly failures = new Map<string, Failure>();
  private readonly options: RenderQueueOptions<Request>;
  private lastRedrawAt = 0;
  private hasDropped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: RenderQueueOptions<Request>) {
    this.options = options;
  }

  /** Call whenever a canvas draws a raster element, whether or not it needs a render. */
  noteRedraw(): void {
    this.lastRedrawAt = performance.now();
  }

  /** Queue a render, or confirm that a queued one is still wanted. */
  request(request: Request, { hasFallback }: { hasFallback: boolean }): void {
    if (this.hasGivenUp(request.key)) return;
    const now = performance.now();
    const existing = this.jobs.get(request.key);
    if (existing?.request.width === request.width) {
      existing.requestedAt = now;
      return;
    }
    if (existing) this.cancel(existing);
    const settledAt = hasFallback ? now + SETTLE_MS : now;
    const retryAt = this.failures.get(request.key)?.retryAt ?? 0;
    this.jobs.set(request.key, {
      request,
      requestedAt: now,
      startAt: Math.max(settledAt, retryAt),
      controller: null,
    });
    this.schedule();
  }

  /** Drops work that has just become pointless, instead of waiting until it goes stale. */
  cancelWhere(isPointless: (request: Request) => boolean): void {
    for (const job of this.jobs.values()) {
      if (isPointless(job.request)) this.cancel(job);
    }
  }

  /** True when a source failed too often to be tried again. */
  hasGivenUp(key: string): boolean {
    return (this.failures.get(key)?.attempts ?? 0) >= MAX_ATTEMPTS;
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
      const staleMs = job.controller ? STALE_MS : WAITING_STALE_MS;
      if (this.lastRedrawAt - job.requestedAt <= staleMs) continue;
      this.cancel(job);
      this.hasDropped = true;
    }
    if (this.hasDropped && this.jobs.size === 0) {
      this.hasDropped = false;
      this.options.onDropped();
    }
  }

  private cancel(job: Job<Request>): void {
    this.jobs.delete(job.request.key);
    job.controller?.abort();
  }

  private async start(job: Job<Request>): Promise<void> {
    const controller = new AbortController();
    job.controller = controller;
    let raster: Raster;
    try {
      raster = await this.options.render(job.request, controller.signal);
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
    this.jobs.delete(job.request.key);
    this.failures.delete(job.request.key);
    this.schedule();
    this.options.onRendered(job.request, raster);
  }

  private handleFailure(job: Job<Request>, error: unknown): void {
    const { key, element } = job.request;
    const attempts = (this.failures.get(key)?.attempts ?? 0) + 1;
    const retryAt = performance.now() + RETRY_DELAY_MS * attempts;
    this.failures.set(key, { attempts, retryAt });
    if (attempts < MAX_ATTEMPTS) {
      job.startAt = retryAt;
      job.controller = null;
    } else {
      this.jobs.delete(key);
      console.error(`Could not render ${element.type} after ${attempts} attempts`, error);
      this.options.onGivenUp();
    }
  }
}
