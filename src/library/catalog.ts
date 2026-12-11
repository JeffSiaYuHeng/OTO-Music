import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import { AUDIO_EXTENSIONS } from '../core/config';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import type { LibraryCatalog, Song, SongDetail } from '../core/types';

const generatingByUser = new Map<string, Promise<LibraryCatalog>>();

async function listAudioFiles(songsDir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(songsDir);
    return entries.filter((e) => AUDIO_EXTENSIONS.has(path.extname(e).toLowerCase())).sort();
  } catch {
    return [];
  }
}

async function coverFor(songsDir: string, file: string): Promise<{ url: string; exists: boolean }> {
  const base = file.replace(/\.[^.]+$/, '');
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const candidate = `${base}${ext}`;
    const exists = await fs
      .stat(path.join(songsDir, candidate))
      .then(() => true)
      .catch(() => false);
    if (exists) return { url: `/api/media/${encodeURIComponent(candidate)}`, exists: true };
  }
  return { url: '', exists: false };
}

export async function scanLibrary(scope: UserScope = DEFAULT_SCOPE): Promise<SongDetail[]> {
  const files = await listAudioFiles(scope.songsDir);
  const out: SongDetail[] = [];

  for (const file of files) {
    const full = path.join(scope.songsDir, file);
    const id = file.replace(/\.[^.]+$/, '');
    const dash = id.indexOf(' - ');
    const fallbackArtist = dash > 0 ? id.slice(0, dash).trim() : '';
    const fallbackTitle = dash > 0 ? id.slice(dash + 3).trim() : id;

    try {
      const meta = await parseFile(full, { duration: true });
      const cover = await coverFor(scope.songsDir, file);
      const stat = await fs.stat(full);
      out.push({
        id,
        filename: file,
        title: meta.common.title ?? fallbackTitle,
        artist: meta.common.artist ?? fallbackArtist ?? 'Unknown Artist',
        album: meta.common.album ?? 'Unknown Album',
        duration: meta.format.duration ? Math.round(meta.format.duration) : 0,
        coverUrl: cover.url,
        src: `/api/media/${encodeURIComponent(file)}`,
        addedAt: stat.mtimeMs,
        sizeBytes: stat.size,
        bitrate: meta.format.bitrate,
        sampleRate: meta.format.sampleRate,
        codec: meta.format.codec,
        hasCover: cover.exists || Boolean(meta.common.picture?.length),
        year: meta.common.year,
        trackNumber: meta.common.track?.no ?? undefined,
        totalTracks: meta.common.track?.of ?? undefined,
        genre: meta.common.genre?.[0],
      });
    } catch {
      const fallbackStat = await fs.stat(full).catch(() => null);
      out.push({
        id,
        filename: file,
        title: fallbackTitle,
        artist: fallbackArtist || 'Unknown Artist',
        album: 'Unknown Album',
        duration: 0,
        coverUrl: '',
        src: `/api/media/${encodeURIComponent(file)}`,
        addedAt: fallbackStat?.mtimeMs ?? 0,
        sizeBytes: 0,
        hasCover: false,
      });
    }
  }
  return out;
}

/** Regenerate the catalog file for a user scope; concurrent calls per user share one run. */
export function regenerateCatalog(scope: UserScope = DEFAULT_SCOPE): Promise<LibraryCatalog> {
  const existing = generatingByUser.get(scope.userId);
  if (existing) return existing;

  const job = (async () => {
    const details = await scanLibrary(scope);
    const songs: Song[] = details.map((d) => ({
      id: d.id,
      title: d.title,
      artist: d.artist,
      album: d.album,
      duration: d.duration,
      coverUrl: d.coverUrl,
      src: d.src,
      addedAt: d.addedAt,
      year: d.year,
      trackNumber: d.trackNumber,
      totalTracks: d.totalTracks,
      genre: d.genre,
      bitrate: d.bitrate,
    }));
    const catalog: LibraryCatalog = { generatedAt: Date.now(), songs };
    await fs.mkdir(scope.cacheDir, { recursive: true });
    await fs.writeFile(scope.catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
    return catalog;
  })().finally(() => {
    generatingByUser.delete(scope.userId);
  });

  generatingByUser.set(scope.userId, job);
  return job;
}

const catalogMemCache = new Map<string, { mtimeMs: number; size: number; data: LibraryCatalog }>();

export async function readCatalog(scope: UserScope = DEFAULT_SCOPE): Promise<LibraryCatalog> {
  try {
    const st = await fs.stat(scope.catalogFile);
    const hit = catalogMemCache.get(scope.catalogFile);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
      return hit.data;
    }
    const raw = await fs.readFile(scope.catalogFile, 'utf-8');
    const parsed = JSON.parse(raw) as LibraryCatalog;
    catalogMemCache.set(scope.catalogFile, { mtimeMs: st.mtimeMs, size: st.size, data: parsed });
    return parsed;
  } catch {
    catalogMemCache.delete(scope.catalogFile);
    return regenerateCatalog(scope);
  }
}
