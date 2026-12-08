import { readCatalog } from './catalog';
import { lookupAcrossProviders, TRUST_THRESHOLD } from '../providers/index';
import type { MetadataCandidate } from '../providers/types';
import { updateTrack } from './edit';

export interface EnrichResult {
  filename: string;
  applied: boolean;
  /** Best candidate's confidence, for explaining a rejection in the UI. */
  bestConfidence: number;
  candidates: MetadataCandidate[];
}

/**
 * Look up metadata for one track and optionally apply the best match.
 *
 * `apply` requires a candidate above TRUST_THRESHOLD, so a weak match never
 * overwrites tags a user already has. The candidates are returned either way,
 * which is what lets the UI offer a pick list instead of silently doing nothing.
 */
export async function enrichTrack(filename: string, apply: boolean): Promise<EnrichResult> {
  const catalog = await readCatalog();
  const song = catalog.songs.find((s) => `${s.id}.mp3` === filename || s.id === filename);
  if (!song) throw new Error(`Track not found: ${filename}`);

  const candidates = await lookupAcrossProviders(song.title, song.artist, {
    duration: song.duration,
  });
  const best = candidates[0];
  const bestConfidence = best?.confidence ?? 0;

  if (!apply || !best || best.confidence < TRUST_THRESHOLD) {
    return { filename, applied: false, bestConfidence, candidates };
  }

  const result = await updateTrack({
    filename,
    title: best.title || song.title,
    artist: best.artist || song.artist,
    album: best.album || song.album,
    track: best.trackNumber,
    year: best.year ? String(best.year) : undefined,
    genre: best.genre,
  });

  return { filename: result.filename, applied: true, bestConfidence, candidates };
}

export interface BulkEnrichSummary {
  processed: number;
  updated: number;
  failed: number;
  results: EnrichResult[];
}

/** Enrich every track that is missing an album, artwork or year. */
export async function enrichAll(apply: boolean): Promise<BulkEnrichSummary> {
  const catalog = await readCatalog();
  const targets = catalog.songs.filter(
    (s) => !s.coverUrl || s.album === 'Unknown Album' || !s.year,
  );

  let updated = 0;
  let failed = 0;
  const results: EnrichResult[] = [];

  for (const song of targets) {
    try {
      const r = await enrichTrack(`${song.id}.mp3`, apply);
      results.push(r);
      if (r.applied) updated += 1;
    } catch {
      failed += 1;
    }
  }

  return { processed: targets.length, updated, failed, results };
}
