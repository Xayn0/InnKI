/**
 * Keeps earlier canvas states while an open document is being edited:
 *   1. The state found on opening, recorded right when the first canvas change is saved.
 *   2. At most one snapshot every 10 minutes while the canvas keeps changing.
 *   3. One snapshot right before a restore so no work is ever lost.
 *
 * Every write runs sequentially in the background and swallows errors so keeping history never
 * delays, blocks or fails a document save.
 */
import type { SceneData } from '@/features/canvas/model/types';
import { MIN_AUTO_INTERVAL_MS, sceneHash, type HistoryRepository } from '@/services/persistence';

export class VersionRecorder {
  private readonly documentId: string;
  private readonly initialScene: SceneData;
  private readonly initialHash: string;
  private readonly history: HistoryRepository;
  private readonly now: () => number;
  private hasRecordedOpening = false;
  private lastRecordedAt: number | null = null;
  private lastRecordedHash: string | null = null;
  private pending: Promise<void> = Promise.resolve();

  constructor(
    documentId: string,
    initialScene: SceneData,
    history: HistoryRepository,
    now: () => number = () => Date.now(),
  ) {
    this.documentId = documentId;
    this.initialScene = initialScene;
    this.initialHash = sceneHash(initialScene);
    this.history = history;
    this.now = now;
  }

  /**
   * Called after a document save succeeds. Returns immediately without waiting for history
   * storage so saves are never delayed or failed by history issues.
   */
  onSaved(savedScene: SceneData): void {
    this.enqueue(async () => {
      const hash = sceneHash(savedScene);
      if (!this.hasRecordedOpening) {
        if (hash === this.initialHash) return;
        await this.history.saveVersion({
          documentId: this.documentId,
          reason: 'open',
          scene: this.initialScene,
        });
        this.hasRecordedOpening = true;
        this.lastRecordedAt = this.now();
        this.lastRecordedHash = this.initialHash;
        return;
      }

      if (hash === this.lastRecordedHash) return;
      const currentTime = this.now();
      if (
        this.lastRecordedAt !== null &&
        currentTime - this.lastRecordedAt < MIN_AUTO_INTERVAL_MS
      ) {
        return;
      }
      await this.history.saveVersion({
        documentId: this.documentId,
        reason: 'auto',
        scene: savedScene,
      });
      this.lastRecordedAt = currentTime;
      this.lastRecordedHash = hash;
    });
  }

  /**
   * Called when the user opens Version history: flushes any background history write and records
   * the opening state if the user has edited the canvas before autosave finished.
   */
  prepareForHistory(currentScene: SceneData): Promise<void> {
    this.enqueue(async () => {
      if (this.hasRecordedOpening) return;
      if (sceneHash(currentScene) === this.initialHash) return;
      await this.history.saveVersion({
        documentId: this.documentId,
        reason: 'open',
        scene: this.initialScene,
      });
      this.hasRecordedOpening = true;
      this.lastRecordedAt = this.now();
      this.lastRecordedHash = this.initialHash;
    });
    return this.pending;
  }

  /** Saves the current state right before restoring an earlier version so no work is lost. */
  recordBeforeRestore(currentScene: SceneData): Promise<void> {
    this.enqueue(async () => {
      const currentHash = sceneHash(currentScene);
      if (!this.hasRecordedOpening && currentHash !== this.initialHash) {
        await this.history.saveVersion({
          documentId: this.documentId,
          reason: 'open',
          scene: this.initialScene,
        });
        this.hasRecordedOpening = true;
      }
      await this.history.saveVersion({
        documentId: this.documentId,
        reason: 'before-restore',
        scene: currentScene,
      });
      this.lastRecordedAt = this.now();
      this.lastRecordedHash = currentHash;
    });
    return this.pending;
  }

  /** Resolves once all queued background history writes have settled (never rejects). */
  flush(): Promise<void> {
    return this.pending;
  }

  private enqueue(task: () => Promise<void>): void {
    const run = async () => {
      try {
        await task();
      } catch {
        // History failures must never interrupt editing or saving.
      }
    };
    this.pending = this.pending.then(run, run);
  }
}
