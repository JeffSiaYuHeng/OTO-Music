import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { UserScope } from '../src/core/users';
import { findSameServerMatch, reuseTrackIntoScope } from '../src/library/reuse';

function makeScope(root: string, userId: string): UserScope {
  const songsDir = path.join(root, userId, 'songs');
  const cacheDir = path.join(root, userId, 'cache');
  return {
    userId,
    songsDir,
    cacheDir,
    catalogFile: path.join(cacheDir, 'catalog.json'),
    playlistsFile: path.join(cacheDir, 'playlists.json'),
    orderFile: path.join(cacheDir, 'song-order.json'),
    aliasesFile: path.join(cacheDir, 'artist-aliases.json'),
  };
}

test('findSameServerMatch ignores URLs and single-token queries', async () => {
  assert.equal(await findSameServerMatch('https://www.youtube.com/watch?v=abc', 'user-b'), null);
  assert.equal(await findSameServerMatch('singleword', 'user-b'), null);
});

test('reuseTrackIntoScope hard-links mp3 and cover and rebuilds target catalog', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'oto-reuse-'));
  try {
    const srcScope = makeScope(tmp, 'src-user');
    const dstScope = makeScope(tmp, 'dst-user');
    await fs.mkdir(srcScope.songsDir, { recursive: true });

    const id = 'Artist - Track';
    const srcMp3 = path.join(srcScope.songsDir, `${id}.mp3`);
    const srcCover = path.join(srcScope.songsDir, `${id}.jpg`);
    await fs.writeFile(srcMp3, Buffer.alloc(16_384, 7));
    await fs.writeFile(srcCover, Buffer.from('fake-jpg'));

    const res = await reuseTrackIntoScope(
      {
        sourceScope: srcScope,
        song: {
          id,
          title: 'Track',
          artist: 'Artist',
          album: 'Album',
          duration: 180,
          coverUrl: `/api/media/${encodeURIComponent(id)}.jpg`,
          src: `/api/media/${encodeURIComponent(id)}.mp3`,
          addedAt: Date.now(),
        },
        mp3Path: srcMp3,
        filename: `${id}.mp3`,
        coverPath: srcCover,
      },
      dstScope,
    );

    assert.equal(res.filename, `${id}.mp3`);
    const dstMp3 = path.join(dstScope.songsDir, `${id}.mp3`);
    const dstCover = path.join(dstScope.songsDir, `${id}.jpg`);
    const st = await fs.stat(dstMp3);
    assert.equal(st.size, 16_384);
    assert.ok(st.nlink >= 2);
    const coverBuf = await fs.readFile(dstCover, 'utf-8');
    assert.equal(coverBuf, 'fake-jpg');

    const catalogRaw = await fs.readFile(dstScope.catalogFile, 'utf-8');
    const catalog = JSON.parse(catalogRaw) as { songs: { id: string }[] };
    assert.equal(catalog.songs.some((s) => s.id === id), true);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
