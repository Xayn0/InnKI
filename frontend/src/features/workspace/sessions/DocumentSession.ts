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

const SAVE_PAUSE_MS: Record<Repositories['mode'], number> = { local: 400, cloud: 1500 };

export class DocumentSession {
  readonly documentId: string;
  readonly repositories: Repositories;
  readonly scene: SceneStore;

  readonly damagedCount: number;

  readonly conflictCount: number;
  private camera: Camera | null;

  private readonly loaded: { stored: SceneData; shown: SceneData };

  private saved: DocumentState;

  private sent: SentState[] = [];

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

    if (this.hasUnsavedWork()) this.autosave.contentChanged();

    this.updateNotes();
  }

  getContent(): DocumentContent {
    const { scene } = this.scene.getState();
    const { stored, shown } = this.loaded;
    return {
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

  hasUnsavedWork(): boolean {
    return this.sent.length > 0 || !isSameState(this.saved, this.currentState());
  }

  describeUnsaved(): UnsavedChanges {
    return describeChanges(this.saved, this.sent, this.currentState(), this.camera);
  }

  isReceiving(): boolean {
    return unfinishedWork(this.scene) !== null;
  }

  async flush(): Promise<boolean> {
    const isSaved = await this.autosave.flush();
    const arrival = unfinishedWork(this.scene);
    if (!arrival) return isSaved;
    await arrival;
    return this.autosave.flush();
  }

  noteUnsaved(): void {
    if (!this.hasUnsavedWork()) return;
    const owner = this.repositories.accountId ?? null;

    if (owner !== (getRepositories().accountId ?? null)) return;
    const note = writeNote('unsaved', this.documentId, owner, this.describeUnsaved());

    if (!note) return;
    this.notes.filter(({ key }) => key !== note.key).forEach(forgetNote);
    this.notes = [note];
  }

  prepareHistory(): Promise<void> {
    return this.versions.prepareForHistory(this.scene.getState().scene);
  }

  async restoreScene(earlier: SceneData): Promise<void> {
    const currentScene = this.scene.getState().scene;
    const nextScene = readScene(earlier);
    if (hasRichText(nextScene)) await loadRichText();
    await this.versions.recordBeforeRestore(currentScene);
    this.scene.getState().execute(new ReplaceSceneCommand(currentScene, nextScene));
  }

  dispose(): void {
    this.autosave.stop();
    for (const stop of this.unsubscribe) stop();
  }

  private async save(): Promise<void> {
    const content = this.getContent();
    const mark = nextSaveMark();
    const state = { ...this.currentState(), mark };
    const isRetry = this.sent.length > 0;

    if (!isSameState(this.sent.at(-1) ?? this.saved, state)) this.sent.push(state);

    if (isRetry || this.notes.length > 0) this.noteUnsaved();
    await this.repositories.workspace.saveContent(this.documentId, { ...content, saves: [mark] });
    this.saved = state;
    this.sent = [];
    this.updateNotes();

    this.versions.onSaved(state.scene);
  }

  private updateNotes(): void {
    if (this.notes.length === 0) return;
    if (this.hasUnsavedWork()) return this.noteUnsaved();
    this.notes.forEach(forgetNote);
    this.notes = [];
  }

  private currentState(): DocumentState {
    return { scene: this.scene.getState().scene, thread: getThread(this.documentId) };
  }

  private readableThread(stored: DocumentContent, noted: DocumentState): DocumentState['thread'] {
    const shown = new Set(getThread(this.documentId).map(({ id }) => id));
    const kept = new Set(noted.thread.map(({ id }) => id));
    return stored.thread.filter(({ id }) => shown.has(id) || !kept.has(id));
  }
}

async function notesAbout(documentId: string, { accountId }: Repositories): Promise<DeviceNote[]> {
  return (await listLeftNotes()).filter(
    (note) => note.documentId === documentId && canBelongTo(note, accountId ?? null),
  );
}

function countElements(scene: SceneData): number {
  return Object.keys(scene?.elements ?? {}).length;
}

function hasRichText(scene: SceneData): boolean {
  return Object.values(scene.elements).some(
    ({ type }) => type === 'block' || type === 'text' || type === 'annotation',
  );
}
