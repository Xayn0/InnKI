/**
 * An open document: its scene store, camera and AI thread, and the autosave that writes them back
 * to the repository they were loaded from. There is one session per document, however many panes
 * show it (see sessionStore).
 */
import { getThread, hydrateThread, subscribeToThread } from '@/features/ai';
import { loadRichText } from '@/features/blocks';
import {
  createSceneStore,
  isWriting,
  readScene,
  type Camera,
  type SceneData,
  type SceneStore,
} from '@/features/canvas';
import type { DocumentContent, Repositories, WorkspaceRepository } from '@/services/persistence';
import { Autosave, type AutosaveOptions } from './Autosave';
import {
  applyUnsavedChanges,
  forgetUnsavedChanges,
  noteUnsavedChanges,
  readUnsavedChanges,
} from './unsavedChanges';

/**
 * How long to wait for a pause in the writing. In this browser it is short, because it costs little.
 * An account is saved to less often to keep the traffic low.
 */
const SAVE_PAUSE_MS: Record<Repositories['mode'], number> = { local: 400, cloud: 1500 };

export class DocumentSession {
  readonly documentId: string;
  readonly scene: SceneStore;
  /** Elements of the stored document that are damaged and therefore not shown. */
  readonly damagedCount: number;
  private camera: Camera | null;
  /** The scene as it was loaded, before and after leaving out what is damaged. */
  private readonly loaded: { stored: SceneData; shown: SceneData };
  private savedScene: SceneData;
  /** Whether localStorage may hold a note of changes that are not saved yet. */
  private hasNote: boolean;
  private readonly workspace: WorkspaceRepository;
  private readonly autosave: Autosave;
  private readonly unsubscribe: Array<() => void>;

  static async load(
    documentId: string,
    repositories: Repositories,
    onStatusChange: AutosaveOptions['onStatusChange'],
  ): Promise<DocumentSession> {
    const content = await repositories.workspace.loadContent(documentId);
    const session = new DocumentSession(documentId, content, repositories, onStatusChange);
    // Otherwise the source of blocks and formulas would flash up first.
    if (hasRichText(session.scene.getState().scene)) await loadRichText();
    return session;
  }

  private constructor(
    documentId: string,
    content: DocumentContent,
    { workspace, mode }: Repositories,
    onStatusChange: AutosaveOptions['onStatusChange'],
  ) {
    this.documentId = documentId;
    this.workspace = workspace;

    const shown = readScene(content.scene);
    this.loaded = { stored: content.scene, shown };
    this.damagedCount = countElements(content.scene) - countElements(shown);
    this.savedScene = shown;

    const unsaved = readUnsavedChanges(documentId);
    this.hasNote = unsaved !== null;
    this.camera = unsaved?.camera ?? content.camera;
    this.scene = createSceneStore(unsaved ? applyUnsavedChanges(shown, unsaved) : shown);

    this.autosave = new Autosave({
      pauseMs: SAVE_PAUSE_MS[mode],
      save: () => this.save(),
      isBusy: isWriting,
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
    if (this.hasNote) this.autosave.contentChanged();
  }

  getContent(): DocumentContent {
    const { scene } = this.scene.getState();
    const { stored, shown } = this.loaded;
    return {
      // Moving the view or asking a question is no reason to delete the damaged elements for good.
      scene: scene === shown ? stored : scene,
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

  /** Notes down in an instant what a save may no longer manage. Call it when the page may close. */
  noteUnsaved(): void {
    const { scene } = this.scene.getState();
    if (scene === this.savedScene) return;
    noteUnsavedChanges(this.documentId, this.savedScene, scene, this.camera);
    this.hasNote = true;
  }

  /** Ends the session. Anything not saved yet is lost, so flush first. */
  dispose(): void {
    this.autosave.stop();
    for (const stop of this.unsubscribe) stop();
  }

  private async save(): Promise<void> {
    const { scene } = this.scene.getState();
    await this.workspace.saveContent(this.documentId, this.getContent());
    this.savedScene = scene;
    if (this.hasNote && this.scene.getState().scene === scene) {
      forgetUnsavedChanges(this.documentId);
      this.hasNote = false;
    }
  }
}

/** Also counts the elements of a damaged scene, whose shape is not certain. */
function countElements(scene: SceneData): number {
  return Object.keys(scene?.elements ?? {}).length;
}

function hasRichText(scene: SceneData): boolean {
  return Object.values(scene.elements).some(
    ({ type }) => type === 'block' || type === 'text' || type === 'annotation',
  );
}
