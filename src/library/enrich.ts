import { readCatalog } from './catalog';
import { lookupAcrossProviders } from '../providers/index';
import { updateTrack } from './edit';

export interface EnrichResult {
  filename: string;
  applied: boolean;
  candidates: Awaited<ReturnType<typeof lookupAcrossProviders>>;
}

/** Look up metadata for one track and optionally apply the best match. */
export async function enrichTrack(filename: string, apply: boolean): Promise<EnrichResult> {
  const catalog = await readCatalog();
  const song = catalog.songs.find((s) => `${s.id}.mp3` === filename || s.id === filename);
  if (!song) throw new Error(`Track not found: ${filename}`);

  const candidates = await lookupAcrossProviders(song.title, song.artist);
  const best = candidates[0];

  if (!apply || !best || best.score < 60) {
    return { filename, applied: false, candidates };
  }

  const result = await updateTrack({
    filename,
    title: best.title || song.title,
    artist: best.artist || song.artist,
    album: best.album || song.album,
  });

  return { filename: result.filename, applied: true, candidates };
}

/** Enrich every track that is missing an album or artwork. */
export async function enrichAll(
  apply: boolean,
): Promise<{ processed: number; updated: number; results: EnrichResult[] }> {
  const catalog = await readCatalog();
  const targets = catalog.songs.filter((s) => !s.coverUrl || s.album === 'Unknown Album');

  const results: EnrichResult[] = [];
  let updated = 0;
  for (const song of targets) {
    try {
      const r = await enrichTrack(`${song.id}.mp3`, apply);
      results.push(r);
      if (r.applied) updated += 1;
    } catch {
      /* skip individual failures */
    }
  }
  return { processed: targets.length, updated, results };
}
