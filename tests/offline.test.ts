import assert from 'node:assert/strict';
import test from 'node:test';
import { OfflineManager } from '../lib/offline';

function makeEntry(id: string, pinned: boolean, sizeBytes: number) {
  return {
    id,
    srcPath: `/api/media/${encodeURIComponent(id)}.mp3`,
    coverPath: `/api/media/${encodeURIComponent(id)}.jpg`,
    sizeBytes,
    pinned,
    cachedAt: 1000,
    lastPlayedAt: 1000,
  };
}

test('OfflineManager.removeSong removes cached entry and updates stats', async () => {
  const mgr = new OfflineManager();
  // Seed internal entries map for unit testing without browser IndexedDB/CacheStorage
  const internal = mgr as unknown as {
    initialized: boolean;
    entries: Map<string, ReturnType<typeof makeEntry>>;
    recomputeAndEmit: () => Promise<void>;
  };
  internal.initialized = true;
  internal.entries.set('song-a', makeEntry('song-a', true, 1200));
  internal.entries.set('song-b', makeEntry('song-b', false, 800));
  await internal.recomputeAndEmit();

  assert.equal(mgr.getSnapshot().cachedIds.size, 2);
  await mgr.removeSong('song-a');

  const snap = mgr.getSnapshot();
  assert.equal(snap.cachedIds.has('song-a'), false);
  assert.equal(snap.pinnedIds.has('song-a'), false);
  assert.equal(snap.cachedIds.has('song-b'), true);
  assert.equal(snap.stats.pinnedCount, 0);
  assert.equal(snap.stats.autoCount, 1);
  assert.equal(snap.stats.totalBytes, 800);
});

test('OfflineManager.pruneMissingSongs removes deleted tracks and keeps valid ones', async () => {
  const mgr = new OfflineManager();
  const internal = mgr as unknown as {
    initialized: boolean;
    entries: Map<string, ReturnType<typeof makeEntry>>;
    recomputeAndEmit: () => Promise<void>;
  };
  internal.initialized = true;
  internal.entries.set('kept', makeEntry('kept', true, 2000));
  internal.entries.set('deleted-1', makeEntry('deleted-1', true, 1500));
  internal.entries.set('deleted-2', makeEntry('deleted-2', false, 500));
  await internal.recomputeAndEmit();

  const pruned = await mgr.pruneMissingSongs(new Set(['kept']));
  assert.equal(pruned, 2);

  const snap = mgr.getSnapshot();
  assert.deepEqual(Array.from(snap.cachedIds), ['kept']);
  assert.deepEqual(Array.from(snap.pinnedIds), ['kept']);
  assert.equal(snap.stats.pinnedCount, 1);
  assert.equal(snap.stats.autoCount, 0);
  assert.equal(snap.stats.totalBytes, 2000);

  // Second pass with same validIds is a no-op
  const prunedAgain = await mgr.pruneMissingSongs(new Set(['kept']));
  assert.equal(prunedAgain, 0);
});
