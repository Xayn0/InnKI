/**
 * An open document: its scene store, camera and AI thread, and the autosave that writes them back
 * to the repository they were loaded from. There is one session per document, however many panes
 * show it (see sessionStore).
 */
import { getThread, hydrateThread, subscribeToThread } from '@/features/ai';
import { createSceneStore, type Camera, type SceneStore } from '@/features/canvas';
import type { DocumentContent, WorkspaceRepository } from '@/services/persistence';
import { Autosave, type AutosaveOptions } from './Autosave';

export class DocumentSession {
  readonly documentId: string;
  readonly scene: SceneStore;
  private camera: Camera | null;
  private readonly autosave: Autosave;
  private readonly unsubscribe: Array<() => void>;

  static async load(
    documentId: string,
    repository: WorkspaceRepository,
    onStatusChange: AutosaveOptions['onStatusChange'],
  ): Promise<DocumentSession> {
    const content = await repository.loadContent(documentId);
    return new DocumentSession(documentId, content, repository, onStatusChange);
  }

  private constructor(
    documentId: string,
    content: DocumentContent,
    repository: WorkspaceRepository,
    onStatusChange: AutosaveOptions['onStatusChange'],
  ) {
    this.documentId = documentId;
    this.scene = createSceneStore(content.scene);
    this.camera = content.camera;
    this.autosave = new Autosave({
      save: () => repository.saveContent(documentId, this.getContent()),
      onStatusChange,
    });

    hydrateThread(documentId, content.thread);
    this.unsubscribe = [
      // Selection and previews live in the same store but are not saved.
      this.scene.subscribe((state, previous) => {
        if (state.scene !== previous.scene) this.autosave.contentChanged();
      }),
      subscribeToThread(documentId, () => this.autosave.contentChanged()),
    ];
  }

  getContent(): DocumentContent {
    return {
      scene: this.scene.getState().scene,
      camera: this.camera,
      thread: getThread(this.documentId),
    };
  }

  getCamera(): Camera | null {
    return this.camera;
  }

  setCamera(camera: Camera): void {
    this.camera = camera;
    this.autosave.viewChanged();
  }

  /** Saves now. Resolves to false if that failed. */
  flush(): Promise<boolean> {
    return this.autosave.flush();
  }

  /** Ends the session. Anything not saved yet is lost, so flush first. */
  dispose(): void {
    this.autosave.stop();
    for (const stop of this.unsubscribe) stop();
  }
}
