import fs from 'node:fs/promises';
import path from 'node:path';
import { SONGS_DIR, COVER_EXTENSIONS } from '../core/config';
import { safeJoin } from '../core/path-guard';
import { sanitizeFilename } from '../core/text';
import { writeTags, readTags } from '../download/tagger';
import { regenerateCatalog } from './catalog';
import { recordArtistAlias } from './artist-aliases';

function findCoverFor(base: string): Promise<string | undefined> {
  return (async () => {
    for (const ext of COVER_EXTENSIONS) {
      const candidate = path.join(SONGS_DIR, `${base}${ext}`);
      const ok = await fs
        .stat(candidate)
        .then(() => true)
        .catch(() => false);
      if (ok) return candidate;
    }
    return undefined;
  })();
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
  /**
   * Skip the catalog rebuild. A bulk sweep touches hundreds of tracks; each
   * rebuild re-reads and re-parses every file in the library, so rebuilding per
   * track turns an O(n) job into O(n^2) and stalls for tens of minutes.
   */
  skipCatalogRebuild?: boolean;
}

/**
 * Rename an existing track (filename derives from "Artist - Title") and rewrite
 * its tags + cover file so the whole library stays consistent.
 */
export async function updateTrack(patch: RenamePatch, options: UpdateOptions = {}): Promise<{ filename: string }> {
  const currentPath = safeJoin(SONGS_DIR, patch.filename);
  const currentBase = path.basename(patch.filename, path.extname(patch.filename));

  const existing = await readTags(currentPath);
  const title = patch.title?.trim() || existing.title;
  const artist = patch.artist?.trim() || existing.artist;
  const album = patch.album?.trim() || existing.album;

  const nextBase = sanitizeFilename(artist && title ? `${artist} - ${title}` : title || currentBase);
  const nextFilename = `${nextBase}.mp3`;
  const nextPath = safeJoin(SONGS_DIR, nextFilename);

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

  const cover = await findCoverFor(currentBase);
  if (cover && nextBase !== currentBase) {
    const ext = path.extname(cover);
    await fs.rename(cover, path.join(SONGS_DIR, `${nextBase}${ext}`)).catch(() => {});
  }

  /**
   * A patch that omits track/year/genre means "leave it alone", not "clear it".
   * Writing undefined here used to wipe years off every enriched track, because
   * the bulk sweep only supplies the fields it actually found.
   */
  await writeTags(nextPath, {
    title,
    artist,
    album,
    track: patch.track ?? existing.trackNumber,
    year: patch.year ?? (existing.year ? String(existing.year) : undefined),
    genre: patch.genre ?? existing.genre,
    coverPath: await findCoverFor(nextBase),
  });

  // When a romanised artist is replaced by its Chinese name, remember the pair
  // so the imported playlist order still resolves the old spelling.
  if (patch.artist && existing.artist && patch.artist !== existing.artist) {
    await recordArtistAlias(existing.artist, patch.artist).catch(() => {});
  }

  if (!options.skipCatalogRebuild) await regenerateCatalog();
  return { filename: nextFilename };
}

export async function deleteTrack(filename: string): Promise<void> {
  const target = safeJoin(SONGS_DIR, filename);
  const base = path.basename(filename, path.extname(filename));
  await fs.unlink(target);
  const cover = await findCoverFor(base);
  if (cover) await fs.unlink(cover).catch(() => {});
  await regenerateCatalog();
}
