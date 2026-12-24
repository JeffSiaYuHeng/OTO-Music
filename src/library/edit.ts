import fs from 'node:fs/promises';
import path from 'node:path';
import { COVER_EXTENSIONS } from '../core/config';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import { safeJoin } from '../core/path-guard';
import { sanitizeFilename } from '../core/text';
import { readTags, writeTags } from '../download/tagger';
import { regenerateCatalog } from './catalog';
import { recordArtistAlias } from './artist-aliases';
import { readPlaylists, writePlaylists } from './playlists';
import { pruneOrphanThumbs } from './thumbs';
import { CACHE_DIR } from '../core/config';

async function cleanupLyricsCache(songId: string): Promise<void> {
  if (!songId) return;
  const cacheKey = songId.replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]/g, '_').slice(0, 120);
  const cacheFile = path.join(CACHE_DIR, 'lyrics', `${cacheKey}.json`);
  await fs.unlink(cacheFile).catch(() => {});
}

async function syncPlaylistsForTrack(
  oldId: string,
  newId: string | null,
  scope: UserScope,
): Promise<void> {
  const playlists = await readPlaylists(scope);
  let changed = false;
  const next: Record<string, string[]> = {};
  for (const [name, ids] of Object.entries(playlists)) {
    if (!ids.includes(oldId)) {
      next[name] = ids;
      continue;
    }
    changed = true;
    if (newId === null) {
      next[name] = ids.filter((id) => id !== oldId);
    } else {
      const mapped = ids.map((id) => (id === oldId ? newId : id));
      next[name] = [...new Set(mapped)];
    }
  }
  if (changed) {
    await writePlaylists(next, scope).catch(() => {});
  }
}

async function findCoverFor(songsDir: string, base: string): Promise<string | undefined> {
  for (const ext of COVER_EXTENSIONS) {
    const candidate = path.join(songsDir, `${base}${ext}`);
    const exists = await fs
      .stat(candidate)
      .then(() => true)
      .catch(() => false);
    if (exists) return candidate;
  }
  return undefined;
}

export interface RenamePatch {
  filename: string;
  title?: string;
  artist?: string;
  album?: string;
  track?: number;
  year?: string;
  genre?: string;
}

export interface UpdateOptions {
  skipCatalogRebuild?: boolean;
}

export async function updateTrack(
  patch: RenamePatch,
  options: UpdateOptions = {},
  scope: UserScope = DEFAULT_SCOPE,
): Promise<{ filename: string }> {
  const currentPath = safeJoin(scope.songsDir, patch.filename);
  const currentBase = path.basename(patch.filename, path.extname(patch.filename));

  const existing = await readTags(currentPath);
  const title = patch.title?.trim() || existing.title;
  const artist = patch.artist?.trim() || existing.artist;
  const album = patch.album?.trim() || existing.album;

  const nextBase = sanitizeFilename(artist && title ? `${artist} - ${title}` : title || currentBase);
  const nextFilename = `${nextBase}.mp3`;
  const nextPath = safeJoin(scope.songsDir, nextFilename);

  if (nextFilename !== path.basename(patch.filename)) {
    if (
      await fs
        .stat(nextPath)
        .then(() => true)
        .catch(() => false)
    ) {
      throw new Error(`Target file already exists: ${nextFilename}`);
    }
    await fs.rename(currentPath, nextPath);
  }

  const cover = await findCoverFor(scope.songsDir, currentBase);
  if (cover && nextBase !== currentBase) {
    const ext = path.extname(cover);
    await fs.rename(cover, path.join(scope.songsDir, `${nextBase}${ext}`)).catch(() => {});
  }

  await writeTags(nextPath, {
    title,
    artist,
    album,
    track: patch.track ?? existing.trackNumber,
    year: patch.year ?? (existing.year ? String(existing.year) : undefined),
    genre: patch.genre ?? existing.genre,
    coverPath: await findCoverFor(scope.songsDir, nextBase),
  });

  if (patch.artist && existing.artist && patch.artist !== existing.artist) {
    await recordArtistAlias(existing.artist, patch.artist, scope).catch(() => {});
  }

  if (nextBase !== currentBase) {
    await Promise.allSettled([
      syncPlaylistsForTrack(currentBase, nextBase, scope),
      cleanupLyricsCache(currentBase),
    ]);
    void pruneOrphanThumbs(scope.songsDir, scope.cacheDir);
  }

  if (!options.skipCatalogRebuild) await regenerateCatalog(scope);
  return { filename: nextFilename };
}

export async function deleteTrack(filename: string, scope: UserScope = DEFAULT_SCOPE): Promise<void> {
  const target = safeJoin(scope.songsDir, filename);
  const base = path.basename(filename, path.extname(filename));
  await fs.unlink(target).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
  });
  const cover = await findCoverFor(scope.songsDir, base);
  if (cover) await fs.unlink(cover).catch(() => {});
  await Promise.allSettled([
    syncPlaylistsForTrack(base, null, scope),
    cleanupLyricsCache(base),
  ]);
  void pruneOrphanThumbs(scope.songsDir, scope.cacheDir);
  await regenerateCatalog(scope);
}
