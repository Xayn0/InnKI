import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyScene, type SceneData } from '@/features/canvas';
import { AUTO_INTERVAL_MS } from '@/services/persistence';
import { stroke } from '../testing/fixtures';
import { createMemoryRepositories, type MemoryRepositories } from '../testing/memoryRepositories';
import { VersionRecorder } from './VersionRecorder';

const INITIAL = sceneWith('s0');

let now: number;
let repositories: MemoryRepositories;
let recorder: VersionRecorder;

function sceneWith(...ids: string[]): SceneData {
  return {
    ...createEmptyScene(),
    elements: Object.fromEntries(ids.map((id) => [id, stroke(id)])),
    order: ids,
  };
}

beforeEach(() => {
  now = 0;
  repositories = createMemoryRepositories('local');
  recorder = new VersionRecorder('doc', INITIAL, repositories.history, () => now);
});

describe('VersionRecorder', () => {
  it('records the opening state on the first change of the canvas, then one every 10 minutes', async () => {
    // As when only the view or the conversation has changed.
    recorder.onSaved(INITIAL);
    await recorder.flush();
    expect(repositories.versions).toEqual([]);

    recorder.onSaved(sceneWith('s0', 's1'));
    now += AUTO_INTERVAL_MS - 1;
    recorder.onSaved(sceneWith('s0', 's1', 's2'));
    await recorder.flush();
    expect(repositories.versions).toMatchObject([{ reason: 'open', scene: INITIAL }]);

    now += AUTO_INTERVAL_MS;
    const latest = sceneWith('s0', 's1', 's2', 's3');
    recorder.onSaved(latest);
    await recorder.flush();
    expect(repositories.versions[1]).toMatchObject({ reason: 'auto', scene: latest });
  });

  it('records the current state before a restore, so that no work is lost', async () => {
    const current = sceneWith('s0', 's1');
    await recorder.recordBeforeRestore(current);
    expect(repositories.versions).toMatchObject([
      { reason: 'open', scene: INITIAL },
      { reason: 'before-restore', scene: current },
    ]);
  });

  it('records the current state before a destructive AI change', async () => {
    const current = sceneWith('s0', 's1');
    await recorder.recordBeforeAi(current);
    expect(repositories.versions).toMatchObject([
      { reason: 'open', scene: INITIAL },
      { reason: 'before-ai', scene: current },
    ]);
  });

  it('never fails, and records the opening state once the history works again', async () => {
    const edited = sceneWith('s0', 's1');
    repositories.isHistoryUnavailable = true;
    recorder.onSaved(edited);
    await recorder.recordBeforeRestore(edited);
    expect(repositories.versions).toEqual([]);

    repositories.isHistoryUnavailable = false;
    recorder.onSaved(edited);
    await recorder.flush();
    expect(repositories.versions).toMatchObject([{ reason: 'open', scene: INITIAL }]);
  });
});
