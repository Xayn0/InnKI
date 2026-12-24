import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyScene, type SceneData } from '@/features/canvas';
import { MIN_AUTO_INTERVAL_MS, PersistenceError } from '@/services/persistence';
import { stroke } from '../testing/fixtures';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { VersionRecorder } from './VersionRecorder';

const DOC = 'doc';

let nowMs: number;
let repositories: MemoryRepositories;

function sceneWith(...ids: string[]): SceneData {
  return {
    ...createEmptyScene(),
    elements: Object.fromEntries(ids.map((id) => [id, stroke(id)])),
    order: ids,
  };
}

beforeEach(() => {
  nowMs = Date.parse('2026-12-24T12:00:00.000Z');
  repositories = createMemoryRepositories('local');
});

describe('VersionRecorder', () => {
  it('records the opening state on first canvas change, then at most every 10 minutes', async () => {
    const initial = sceneWith('s0');
    const recorder = new VersionRecorder(DOC, initial, repositories.history, () => nowMs);

    // Saving without changing the canvas (e.g. camera or chat only) records nothing.
    recorder.onSaved(initial);
    await recorder.flush();
    expect(repositories.versions).toHaveLength(0);

    // First real edit records the opening state before the change.
    const edited1 = sceneWith('s0', 's1');
    recorder.onSaved(edited1);
    await recorder.flush();
    expect(repositories.versions).toHaveLength(1);
    expect(repositories.versions[0]).toMatchObject({ reason: 'open', scene: initial });

    // Further edits within 10 minutes do not add snapshots.
    nowMs += 4 * 60 * 1000;
    recorder.onSaved(sceneWith('s0', 's1', 's2'));
    await recorder.flush();
    expect(repositories.versions).toHaveLength(1);

    // After 10 minutes, an edit saves a periodic snapshot.
    // Advance system Date.now too because memoryRepositories checks Date.now for auto interval.
    vi.useFakeTimers();
    try {
      vi.setSystemTime(nowMs + MIN_AUTO_INTERVAL_MS);
      nowMs += MIN_AUTO_INTERVAL_MS;
      const edited3 = sceneWith('s0', 's1', 's2', 's3');
      recorder.onSaved(edited3);
      await recorder.flush();
      expect(repositories.versions).toHaveLength(2);
      expect(repositories.versions[1]).toMatchObject({ reason: 'auto', scene: edited3 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('records the current state before a restore so no work is lost', async () => {
    const initial = sceneWith('s0');
    const current = sceneWith('s0', 's1');
    const recorder = new VersionRecorder(DOC, initial, repositories.history, () => nowMs);

    await recorder.recordBeforeRestore(current);
    expect(repositories.versions.map((v) => v.reason)).toEqual(['open', 'before-restore']);
    expect(repositories.versions[0]?.scene).toEqual(initial);
    expect(repositories.versions[1]?.scene).toEqual(current);
  });

  it('swallows history errors and retries recording the opening state once history works again', async () => {
    const initial = sceneWith('s0');
    const edited = sceneWith('s0', 's1');
    const recorder = new VersionRecorder(DOC, initial, repositories.history, () => nowMs);

    repositories.isHistoryUnavailable = true;
    recorder.onSaved(edited);
    await expect(recorder.flush()).resolves.toBeUndefined();
    expect(repositories.versions).toHaveLength(0);

    repositories.isHistoryUnavailable = false;
    recorder.onSaved(edited);
    await recorder.flush();
    expect(repositories.versions).toHaveLength(1);
    expect(repositories.versions[0]).toMatchObject({ reason: 'open', scene: initial });
  });

  it('never rejects recordBeforeRestore even when history storage fails', async () => {
    vi.spyOn(repositories.history, 'saveVersion').mockRejectedValue(
      new PersistenceError('unavailable', 'No room.'),
    );
    const recorder = new VersionRecorder(DOC, sceneWith('s0'), repositories.history, () => nowMs);
    await expect(recorder.recordBeforeRestore(sceneWith('s0', 's1'))).resolves.toBeUndefined();
  });
});
