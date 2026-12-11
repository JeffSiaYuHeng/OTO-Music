import { readCatalog, scanLibrary, regenerateCatalog } from './catalog';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import { lookupAcrossProviders, TRUST_THRESHOLD } from '../providers/index';
import type { MetadataCandidate } from '../providers/types';
import { updateTrack } from './edit';
import { stripVersionNoise } from './order';
import { artistGenre } from '../providers/artist-genre';

export interface EnrichResult {
  filename: string;
  applied: boolean;
  /** Best candidate's confidence, for explaining a rejection in the UI. */
  bestConfidence: number;
  /** Fields that were actually written, for an honest summary. */
  filled: string[];
  candidates: MetadataCandidate[];
}

export interface EnrichOptions {
  /**
   * Only fill fields that are empty; never overwrite a value the user already
   * has. This is the safe default for a bulk sweep.
   */
  fillGapsOnly?: boolean;
  /**
   * Treat a known-bad artist name as empty. A library built from YouTube
   * searches carries channel names and romanised aliases ("Alphonse Elric" for
   * 卢广仲); those must be replaced, not preserved.
   */
  correctArtists?: boolean;
}

/**
 * Look up metadata for one track and optionally apply the best match.
 *
 * `apply` requires a candidate above TRUST_THRESHOLD, so a weak match never
 * overwrites tags a user already has.
 */
export async function enrichTrack(
  filename: string,
  apply: boolean,
  options: EnrichOptions = {},
  scope: UserScope = DEFAULT_SCOPE,
): Promise<EnrichResult> {
  const catalog = await readCatalog(scope);
  const song = catalog.songs.find((s) => `${s.id}.mp3` === filename || s.id === filename);
  if (!song) throw new Error(`Track not found: ${filename}`);

  // Search on the version-stripped title: a "(Live)" suffix poisons the query
  // and returns live recordings for a studio track.
  const searchTitle = stripVersionNoise(song.title) || song.title;

  const candidates = await lookupAcrossProviders(searchTitle, song.artist, {
    duration: song.duration,
  });
  const best = candidates[0];
  const bestConfidence = best?.confidence ?? 0;

  // Track-level providers often have no genre for CJK catalogue entries (Deezer
  // returns an empty genre array for Jay Chou). The artist entity usually does,
  // so it is a last resort — and only when nothing else supplied one.
  const noGenreYet = !song.genre && !candidates.some((c) => c.genre);
  const genreFallback = noGenreYet ? await artistGenre(song.artist) : undefined;

  if (!apply || (!best && !genreFallback) || (best && best.confidence < TRUST_THRESHOLD && !genreFallback)) {
    return { filename, applied: false, bestConfidence, filled: [], candidates };
  }

  const fillGapsOnly = options.fillGapsOnly ?? false;
  const isBlank = (v?: string) => !v || v === 'Unknown Album' || v === 'Unknown Artist';

  // Channel names, label accounts and romanised aliases are not the performing
  // artist. When a caller opts in, replace those rather than treating them as
  // intentional user data.
  const SUSPECT_ARTIST =
    /(official|channel|records|topic$|music$|vevo|lyric|entertainment|studio)/i;
  const artistNeedsFix =
    options.correctArtists === true &&
    (isBlank(song.artist) || SUSPECT_ARTIST.test(song.artist));

  const next = {
    title: fillGapsOnly ? (isBlank(song.title) ? best?.title : song.title) : best?.title || song.title,
    artist: fillGapsOnly && !artistNeedsFix ? song.artist : best?.artist || song.artist,
    album: fillGapsOnly ? (isBlank(song.album) ? best?.album : song.album) : best?.album || song.album,
    track: fillGapsOnly ? (song.trackNumber ?? best?.trackNumber) : best?.trackNumber,
    year: !song.year && best?.year ? String(best.year) : undefined,
    genre: !song.genre ? (best?.genre ?? genreFallback) : undefined,
  };

  const filled: string[] = [];
  if (next.title !== song.title) filled.push('title');
  if (next.artist !== song.artist) filled.push('artist');
  if (next.album && next.album !== song.album) filled.push('album');
  if (next.track && next.track !== song.trackNumber) filled.push('track');
  if (next.year) filled.push('year');
  if (next.genre) filled.push('genre');

  if (filled.length === 0) {
    return { filename, applied: false, bestConfidence, filled, candidates };
  }

  const result = await updateTrack(
    {
      filename,
      title: next.title,
      artist: next.artist,
      album: next.album,
      track: next.track,
      year: next.year,
      genre: next.genre,
    },
    { skipCatalogRebuild: Boolean(options.fillGapsOnly) },
    scope,
  );

  return { filename: result.filename, applied: true, bestConfidence, filled, candidates };
}

export interface BulkEnrichSummary {
  processed: number;
  updated: number;
  failed: number;
  /** Tracks skipped because nothing was missing. */
  skipped: number;
  results: EnrichResult[];
}

/** Fields whose absence makes a track worth enriching. */
function needsWork(song: { genre?: string; album: string; year?: number; trackNumber?: number }): boolean {
  return !song.genre || song.album === 'Unknown Album' || !song.year || !song.trackNumber;
}

/**
 * Enrich tracks missing genre/album/year/track.
 *
 * The catalog is read once and updated in place: re-reading it per track made a
 * 400-track sweep take minutes of pure disk I/O.
 */
export async function enrichAll(
  apply: boolean,
  options: EnrichOptions & { limit?: number; onProgress?: (done: number, total: number) => void } = {},
  scope: UserScope = DEFAULT_SCOPE,
): Promise<BulkEnrichSummary> {
  const catalog = await readCatalog(scope);
  let targets = catalog.songs.filter(needsWork);
  if (options.limit && options.limit > 0) targets = targets.slice(0, options.limit);

  let updated = 0;
  let failed = 0;
  const results: EnrichResult[] = [];

  for (let i = 0; i < targets.length; i += 1) {
    const song = targets[i];
    try {
      const r = await enrichTrack(`${song.id}.mp3`, apply, options, scope);
      results.push(r);
      if (r.applied) updated += 1;
    } catch {
      failed += 1;
    }
    options.onProgress?.(i + 1, targets.length);
  }

  // One rebuild for the whole sweep, not one per track.
  if (apply && updated > 0) await regenerateCatalog(scope);

  return {
    processed: targets.length,
    updated,
    failed,
    skipped: catalog.songs.length - targets.length,
    results,
  };
}

/** Count how many tracks would be touched by a sweep. */
export async function enrichTargets(scope: UserScope = DEFAULT_SCOPE): Promise<number> {
  const songs = await scanLibrary(scope);
  return songs.filter(needsWork).length;
}
