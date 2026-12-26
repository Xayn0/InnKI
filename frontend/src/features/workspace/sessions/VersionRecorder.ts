/**
 * Keeps earlier canvas states while an open document is being edited:
 *   1. The state found on opening, once the first change of the canvas is saved.
 *   2. At most one more every 10 minutes while the canvas keeps changing.
 *   3. The current one right before a restore, so that no work is ever lost.
 *
 * Everything runs in the background, one write after the other, and errors are swallowed: keeping
 * history never delays, blocks or fails a save. Nor does it make the pen stutter: a full page is read only
 * when a version is due, and only while nobody is writing. A scene is never changed in place, so
 * comparing the objects is enough here.
 */
import { pauseInWriting } from '@/features/canvas';
import type { SceneData } from '@/features/canvas/model/types';
import {
  AUTO_INTERVAL_MS,
  type VersionReason,
  type VersionRepository,
} from '@/services/persistence';

export class VersionRecorder {
  private readonly documentId: string;
  private readonly initialScene: SceneData;
  private readonly history: VersionRepository;
  private readonly now: () => number;
  /** The latest state that is in the history. Null until the opening state is. */
  private recorded: { scene: SceneData; at: number } | null = null;
  private pending: Promise<void> = Promise.resolve();

  constructor(
    documentId: string,
    initialScene: SceneData,
    history: VersionRepository,
    now: () => number = () => Date.now(),
  ) {
    this.documentId = documentId;
    this.initialScene = initialScene;
    this.history = history;
    this.now = now;
  }

  /** Called after each successful save of the document. */
  onSaved(scene: SceneData): void {
    if (this.recorded && !this.isDue(scene)) return;
    this.enqueue(async () => {
      if (!this.recorded) await this.recordOpening(scene);
      else if (this.isDue(scene)) await this.record('auto', scene);
    });
  }

  /** Called when the user opens the history, which then also has the state found on opening. */
  prepareForHistory(currentScene: SceneData): Promise<void> {
    return this.enqueue(() => this.recordOpening(currentScene));
  }

  recordBeforeRestore(currentScene: SceneData): Promise<void> {
    return this.enqueue(async () => {
      await this.recordOpening(currentScene);
      await this.record('before-restore', currentScene);
    });
  }

  recordBeforeAi(currentScene: SceneData): Promise<void> {
    return this.enqueue(async () => {
      await this.recordOpening(currentScene);
      await this.record('before-ai', currentScene);
    });
  }

  /** Resolves once all queued background history writes have settled (never rejects). */
  flush(): Promise<void> {
    return this.pending;
  }

  private isDue(scene: SceneData): boolean {
    if (!this.recorded || scene === this.recorded.scene) return false;
    return this.now() - this.recorded.at >= AUTO_INTERVAL_MS;
  }

  private async recordOpening(currentScene: SceneData): Promise<void> {
    if (!this.recorded && currentScene !== this.initialScene) {
      await this.record('open', this.initialScene);
    }
  }

  private async record(reason: VersionReason, scene: SceneData): Promise<void> {
    const { documentId } = this;
    await this.history.saveVersion({ documentId, reason, scene }, pauseInWriting);
    this.recorded = { scene, at: this.now() };
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    this.pending = this.pending.then(task).catch((error: unknown) => {
      console.warn('This state is not in the version history', error);
    });
    return this.pending;
  }
}
