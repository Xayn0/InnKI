/**
 * An open document: its scene store, camera and AI thread, and the autosave that writes them back
 * to the repository they were loaded from. There is one session per document, however many panes
 * show it (see sessionStore).
 */
import {
  getThread,
  hydrateThread,
  onBeforeDestructiveAccept,
  subscribeToThread,
} from '@/features/ai';
import { loadRichText } from '@/features/blocks';
import {
  createSceneStore,
  isWriting,
  readScene,
  type Camera,
  type SceneData,
  type SceneStore,
} from '@/features/canvas';
import { ReplaceSceneCommand } from '@/features/history';
import {
  canBelongTo,
  deepEqual,
  forgetNote,
  getRepositories,
  listLeftNotes,
  nextSaveMark,
  unfinishedWork,
  writeNote,
  type DeviceNote,
  type DocumentContent,
  type Repositories,
} from '@/services/persistence';
import { toast } from '@/shared/ui';
import { Autosave, type AutosaveOptions } from './Autosave';
import {
  applyChanges,
  describeChanges,
  isSameState,
  readChanges,
  type AppliedChanges,
  type DocumentState,
  type SentState,
  type UnsavedChanges,
} from './unsavedChanges';
import { VersionRecorder } from './VersionRecorder';

/**
 * How long to wait for a pause in the writing. In this browser it is short, because it costs little.
 * An account is saved to less often to keep the traffic low.
 */
const SAVE_PAUSE_MS: Record<Repositories['mode'], number> = { local: 400, cloud: 1500 };

export class DocumentSession {
  readonly documentId: string;
  readonly repositories: Repositories;
  readonly scene: SceneStore;
  /** Elements of the stored document that are damaged and therefore not shown. */
  readonly damagedCount: number;
  /** Elements that are there twice, because they were edited here and elsewhere. */
  readonly conflictCount: number;
  private camera: Camera | null;
  /** The scene as it was loaded, before and after leaving out what is damaged. */
  private readonly loaded: { stored: SceneData; shown: SceneData };
  /** What the repository has, as far as this session was told. */
  private saved: DocumentState;
  /** What it was sent since then. Any of it can have arrived, although no answer came back. */
  private sent: SentState[] = [];
  /** Notes in this browser about changes that this session is going to save. */
  private notes: DeviceNote[];
  private readonly versions: VersionRecorder;
  private readonly autosave: Autosave;
  private readonly unsubscribe: Array<() => void>;

  static async load(
    documentId: string,
    repositories: Repositories,
    onStatusChange: AutosaveOptions['onStatusChange'],
    cached?: { sceneStore: SceneStore; savedScene: SceneData },
  ): Promise<DocumentSession> {
    const content = await repositories.workspace.loadContent(documentId);
    const notes = await notesAbout(documentId, repositories);
    const session = new DocumentSession(
      documentId,
      content,
      notes,
      repositories,
      onStatusChange,
      cached,
    );
    // Otherwise the source of blocks and formulas would flash up first.
    if (hasRichText(session.scene.getState().scene)) await loadRichText();
    return session;
  }

  private constructor(
    documentId: string,
    content: DocumentContent,
    notes: DeviceNote[],
    repositories: Repositories,
    onStatusChange: AutosaveOptions['onStatusChange'],
    cached?: { sceneStore: SceneStore; savedScene: SceneData },
  ) {
    this.documentId = documentId;
    this.repositories = repositories;

    const shown = readScene(content.scene);
    this.loaded = { stored: content.scene, shown };
    this.damagedCount = countElements(content.scene) - countElements(shown);

    this.notes = notes;
    const changes = notes.flatMap(({ value }) => readChanges(value) ?? []);
    const current = changes.reduce<AppliedChanges>(
      (state, change) => {
        const applied = applyChanges({ ...content, ...state }, change);
        return { ...applied, conflicts: state.conflicts + applied.conflicts };
      },
      { scene: shown, thread: content.thread, conflicts: 0 },
    );
    this.conflictCount = current.conflicts;
    this.camera = changes.findLast(({ camera }) => camera !== null)?.camera ?? content.camera;
    this.scene =
      cached && deepEqual(cached.savedScene, current.scene)
        ? cached.sceneStore
        : createSceneStore(current.scene);

    hydrateThread(documentId, current.thread);
    this.saved = { scene: shown, thread: this.readableThread(content, current) };
    this.versions = new VersionRecorder(documentId, shown, repositories.history);
    this.autosave = new Autosave({
      pauseMs: SAVE_PAUSE_MS[repositories.mode],
      save: () => this.save(),
      isBusy: isWriting,
      onStatusChange,
    });
    this.unsubscribe = [
      // Selection and previews live in the same store but are not saved.
      this.scene.subscribe((state, previous) => {
        if (state.scene !== previous.scene) this.autosave.contentChanged();
      }),
      subscribeToThread(documentId, () => this.autosave.contentChanged()),
      onBeforeDestructiveAccept((id, beforeScene) => {
        if (id !== this.documentId) return;
        void this.versions.recordBeforeAi(beforeScene);
        toast.info('Change applied', {
          id: 'ai-accept-undo',
          action: { label: 'Undo', onClick: () => this.scene.getState().undo() },
          duration: 8_000,
        });
      }),
    ];
    // From a note, or an answer that arrived while the document was closed.
    if (this.hasUnsavedWork()) this.autosave.contentChanged();
    // Takes the notes over, so that no other window applies them as well.
    this.updateNotes();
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

  /** Whether anything of the user's is only here. Where they were looking does not count. */
  hasUnsavedWork(): boolean {
    return this.sent.length > 0 || !isSameState(this.saved, this.currentState());
  }

  describeUnsaved(): UnsavedChanges {
    return describeChanges(this.saved, this.sent, this.currentState(), this.camera);
  }

  /** Whether a picture is on its way into the document. */
  isReceiving(): boolean {
    return unfinishedWork(this.scene) !== null;
  }

  /** Saves now, and then once more what is still on its way. Resolves to false if that failed. */
  async flush(): Promise<boolean> {
    const isSaved = await this.autosave.flush();
    const arrival = unfinishedWork(this.scene);
    if (!arrival) return isSaved;
    await arrival;
    return this.autosave.flush();
  }

  /** Notes down in an instant what a save may no longer manage. Call it when the page may close. */
  noteUnsaved(): void {
    if (!this.hasUnsavedWork()) return;
    const owner = this.repositories.accountId ?? null;
    // Once an account is signed out, nothing of it may be left in this browser.
    if (owner !== (getRepositories().accountId ?? null)) return;
    const note = writeNote('unsaved', this.documentId, owner, this.describeUnsaved());
    // Without room for the new note, the ones that it replaces are better than nothing.
    if (!note) return;
    this.notes.filter(({ key }) => key !== note.key).forEach(forgetNote);
    this.notes = [note];
  }

  /** Awaited before the version history is shown, so that it has everything it should have. */
  prepareHistory(): Promise<void> {
    return this.versions.prepareForHistory(this.scene.getState().scene);
  }

  /**
   * Puts an earlier state onto the canvas, in one step that can be undone. The current one goes into the
   * version history first. The conversations stay as they are.
   */
  async restoreScene(earlier: SceneData): Promise<void> {
    const currentScene = this.scene.getState().scene;
    const nextScene = readScene(earlier);
    if (hasRichText(nextScene)) await loadRichText();
    await this.versions.recordBeforeRestore(currentScene);
    this.scene.getState().execute(new ReplaceSceneCommand(currentScene, nextScene));
  }

  /** Ends the session. Anything not saved yet is lost, so flush first. */
  dispose(): void {
    this.autosave.stop();
    for (const stop of this.unsubscribe) stop();
  }

  private async save(): Promise<void> {
    const content = this.getContent();
    const mark = nextSaveMark();
    const state = { ...this.currentState(), mark };
    const isRetry = this.sent.length > 0;
    // Trying again with the same content makes no difference to what can have arrived.
    if (!isSameState(this.sent.at(-1) ?? this.saved, state)) this.sent.push(state);
    // A note has to know of every save that may arrive. While saving fails, there is one in any case,
    // because the page may crash.
    if (isRetry || this.notes.length > 0) this.noteUnsaved();
    await this.repositories.workspace.saveContent(this.documentId, { ...content, saves: [mark] });
    this.saved = state;
    this.sent = [];
    this.updateNotes();
    // Never awaited: history must not delay, block or fail saving the document.
    this.versions.onSaved(state.scene);
  }

  /** What was noted is saved now, except for what has changed since the save began. */
  private updateNotes(): void {
    if (this.notes.length === 0) return;
    if (this.hasUnsavedWork()) return this.noteUnsaved();
    this.notes.forEach(forgetNote);
    this.notes = [];
  }

  private currentState(): DocumentState {
    return { scene: this.scene.getState().scene, thread: getThread(this.documentId) };
  }

  /** The stored messages, without those that cannot be shown and would look like deleted ones. */
  private readableThread(stored: DocumentContent, noted: DocumentState): DocumentState['thread'] {
    const shown = new Set(getThread(this.documentId).map(({ id }) => id));
    const kept = new Set(noted.thread.map(({ id }) => id));
    return stored.thread.filter(({ id }) => shown.has(id) || !kept.has(id));
  }
}

/** What closed pages have left for this document. */
async function notesAbout(documentId: string, { accountId }: Repositories): Promise<DeviceNote[]> {
  return (await listLeftNotes()).filter(
    (note) => note.documentId === documentId && canBelongTo(note, accountId ?? null),
  );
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
