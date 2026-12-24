import fs from 'node:fs/promises';
import path from 'node:path';
import { COVER_EXTENSIONS } from '../core/config';
import { safeJoin } from '../core/path-guard';
import { normalizeForMatch, splitArtistTitle } from '../core/text';
import type { Song } from '../core/types';
import { getUserScope, listUsersSync, type UserScope } from '../core/users';
import { readCatalog, regenerateCatalog } from './catalog';
import { prewarmCoverThumbs } from './thumbs';

export interface ServerReuseMatch {
  sourceScope: UserScope;
  song: Song;
  mp3Path: string;
  filename: string;
  coverPath?: string;
}

async function linkOrCopy(src: string, dest: string): Promise<void> {
  try {
    await fs.link(src, dest);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') return;
    if (code === 'EXDEV' || code === 'EPERM' || code === 'ENOTSUP') {
      await fs.copyFile(src, dest);
      return;
    }
    throw err;
  }
}

async function findCoverForBase(songsDir: string, base: string): Promise<string | undefined> {
  for (const ext of COVER_EXTENSIONS) {
    const candidate = path.join(songsDir, `${base}${ext}`);
    const st = await fs.stat(candidate).catch(() => null);
    if (st?.isFile() && st.size > 0) return candidate;
  }
  return undefined;
}

/**
 * Look up an exact normalized `(artist, title)` match in other users' libraries
 * on the same host so friends don't re-download or duplicate identical files.
 */
export async function findSameServerMatch(
  query: string,
  targetUserId: string,
  expectedDuration?: number,
): Promise<ServerReuseMatch | null> {
  if (/^https?:\/\//i.test(query.trim())) return null;

  const { artist: rawArtist, title: rawTitle } = splitArtistTitle(query);
  const wantArtist = normalizeForMatch(rawArtist);
  const wantTitle = normalizeForMatch(rawTitle);
  if (!wantArtist || !wantTitle) return null;

  const users = listUsersSync();
  for (const user of users) {
    if (user.id === targetUserId) continue;
    const scope = getUserScope(user.id);
    const catalog = await readCatalog(scope).catch(() => ({ generatedAt: 0, songs: [] }));

    for (const song of catalog.songs) {
      if (normalizeForMatch(song.artist) !== wantArtist) continue;
      if (normalizeForMatch(song.title) !== wantTitle) continue;
      if (
        typeof expectedDuration === 'number' &&
        expectedDuration > 0 &&
        song.duration > 0 &&
        Math.abs(song.duration - expectedDuration) > 20
      ) {
        continue;
      }

      const filename = `${song.id}.mp3`;
      let mp3Path: string;
      try {
        mp3Path = safeJoin(scope.songsDir, filename);
      } catch {
        continue;
      }
      const st = await fs.stat(mp3Path).catch(() => null);
      if (!st?.isFile() || st.size < 10_000) continue;

      const coverPath = await findCoverForBase(scope.songsDir, song.id);
      return { sourceScope: scope, song, mp3Path, filename, coverPath };
    }
  }

  return null;
}

/**
 * Hard-link (or copy across filesystems) an existing server-local track and its
 * cover into `targetScope`, then rebuild `targetScope`'s catalog immediately.
 */
export async function reuseTrackIntoScope(
  match: ServerReuseMatch,
  targetScope: UserScope,
): Promise<{ filename: string; generatedAt: number }> {
  await fs.mkdir(targetScope.songsDir, { recursive: true });
  const destMp3 = safeJoin(targetScope.songsDir, match.filename);
  await linkOrCopy(match.mp3Path, destMp3);

  if (match.coverPath) {
    const ext = path.extname(match.coverPath);
    const coverFilename = `${match.song.id}${ext}`;
    const destCover = safeJoin(targetScope.songsDir, coverFilename);
    await linkOrCopy(match.coverPath, destCover).catch(() => {});
    void prewarmCoverThumbs(destCover, targetScope.cacheDir, coverFilename);
  }

  const catalog = await regenerateCatalog(targetScope);
  return { filename: match.filename, generatedAt: catalog.generatedAt };
}
