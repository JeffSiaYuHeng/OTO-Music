import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import { SONGS_DIR, CATALOG_FILE, CACHE_DIR, AUDIO_EXTENSIONS } from '../core/config';
import type { LibraryCatalog, Song, SongDetail } from '../core/types';

let generating: Promise<LibraryCatalog> | null = null;

async function listAudioFiles(): Promise<string[]> {
  try {
    const entries = await fs.readdir(SONGS_DIR);
    return entries.filter((e) => AUDIO_EXTENSIONS.has(path.extname(e).toLowerCase())).sort();
  } catch {
    return [];
  }
}

async function coverFor(file: string): Promise<{ url: string; exists: boolean }> {
  const base = file.replace(/\.[^.]+$/, '');
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const candidate = `${base}${ext}`;
    const exists = await fs
      .stat(path.join(SONGS_DIR, candidate))
      .then(() => true)
      .catch(() => false);
    if (exists) return { url: `/api/media/${encodeURIComponent(candidate)}`, exists: true };
  }
  return { url: '', exists: false };
}

export async function scanLibrary(): Promise<SongDetail[]> {
  const files = await listAudioFiles();
  const out: SongDetail[] = [];

  for (const file of files) {
    const full = path.join(SONGS_DIR, file);
    const id = file.replace(/\.[^.]+$/, '');
    const dash = id.indexOf(' - ');
    const fallbackArtist = dash > 0 ? id.slice(0, dash).trim() : '';
    const fallbackTitle = dash > 0 ? id.slice(dash + 3).trim() : id;

    try {
      const meta = await parseFile(full, { duration: true });
      const cover = await coverFor(file);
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
        // Real file mtime, not a counter. The old `Date.now() + i` made every
        // scan look like a fresh import, so "recently added" meant nothing and
        // newly downloaded tracks could not be surfaced first.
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
      // Unreadable tags still belongs in the library; take its timestamp
      // separately so ordering stays honest.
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

/** Regenerate the catalog file; concurrent calls share one run. */
export function regenerateCatalog(): Promise<LibraryCatalog> {
  if (generating) return generating;
  generating = (async () => {
    const details = await scanLibrary();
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
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(CATALOG_FILE, `${JSON.stringify(catalog, null, 2)}\n`);
    return catalog;
  })().finally(() => {
    generating = null;
  });
  return generating;
}

export async function readCatalog(): Promise<LibraryCatalog> {
  try {
    const raw = await fs.readFile(CATALOG_FILE, 'utf-8');
    return JSON.parse(raw) as LibraryCatalog;
  } catch {
    return regenerateCatalog();
  }
}
