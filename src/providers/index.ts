import { itunesProvider } from './itunes';
import { deezerProvider } from './deezer';
import { musicbrainzProvider } from './musicbrainz';
import { normalizeForMatch } from '../core/text';
import { TtlCache, cacheKey } from './cache';
import type { MetadataCandidate, MetadataProvider, ProviderResult } from './types';

export const PROVIDERS: MetadataProvider[] = [itunesProvider, deezerProvider, musicbrainzProvider];

/** Provider answers are stable for a day; a library enrich sweep reuses them. */
const lookupCache = new TtlCache<MetadataCandidate[]>(24 * 60 * 60 * 1000, 400);

function scoreCandidate(
  result: ProviderResult,
  title: string,
  artist: string,
  targetDuration?: number,
): { score: number; confidence: number } {
  const t = normalizeForMatch(result.title);
  const a = normalizeForMatch(result.artist);
  const wantT = normalizeForMatch(title);
  const wantA = normalizeForMatch(artist);

  let score = 0;

  // Title is the strongest signal: an exact hit is worth more than any
  // combination of the weaker ones.
  if (t === wantT) score += 60;
  else if (t.includes(wantT) || wantT.includes(t)) score += 35;
  else if (t && wantT) {
    // Token overlap catches "Shine On You Crazy Diamond (Pts. 1-5)" against
    // "Shine On You Crazy Diamond, Pts. 1-5" without rewarding unrelated titles.
    const wantTokens = new Set(wantT.split(' ').filter(Boolean));
    const gotTokens = new Set(t.split(' ').filter(Boolean));
    const shared = [...wantTokens].filter((tok) => gotTokens.has(tok)).length;
    if (shared > 0 && shared / Math.max(wantTokens.size, gotTokens.size) >= 0.6) score += 20;
  }

  if (wantA) {
    if (a === wantA) score += 30;
    else if (a.includes(wantA) || wantA.includes(a)) score += 15;
    else score -= 10; // a wrong artist is evidence against the match
  }

  // Duration proximity rejects live/remix/cover versions that share a title.
  if (targetDuration && result.duration && targetDuration > 30) {
    const delta = Math.abs(result.duration - targetDuration);
    if (delta <= 3) score += 15;
    else if (delta <= 10) score += 8;
    else if (delta > 45) score -= 15;
  }

  const confidence = score;
  if (result.coverUrl) score += 10;
  return { score, confidence };
}

export interface LookupOptions {
  /** Duration in seconds of the file being matched, when known. */
  duration?: number;
}

/**
 * Query every enabled provider in parallel and rank the answers.
 * Never throws: a failing provider is simply absent from the result.
 */
export async function lookupAcrossProviders(
  title: string,
  artist = '',
  options: LookupOptions = {},
): Promise<MetadataCandidate[]> {
  const key = `${cacheKey(title, artist)}|${options.duration ?? ''}`;
  const cached = lookupCache.get(key);
  if (cached) return cached;

  const active = PROVIDERS.filter((p) => p.enabled());
  const settled = await Promise.allSettled(active.map((p) => p.lookup(title, artist)));

  const candidates: MetadataCandidate[] = [];
  settled.forEach((outcome, i) => {
    if (outcome.status !== 'fulfilled' || !outcome.value) return;
    const provider = active[i];
    const value = outcome.value;
    const { score, confidence } = scoreCandidate(value, title, artist, options.duration);

    candidates.push({
      provider: provider.name as MetadataCandidate['provider'],
      title: value.title,
      artist: value.artist,
      album: value.album,
      coverUrl: value.coverUrl,
      score,
      confidence,
      year: value.year,
      duration: value.duration,
      trackNumber: value.trackNumber,
      totalTracks: value.totalTracks,
      genre: value.genre,
    });
  });

  candidates.sort((a, b) => b.score - a.score);
  lookupCache.set(key, candidates);
  return candidates;
}

/** How confident a candidate must be before its identity overrides the query. */
export const TRUST_THRESHOLD = 60;

export interface ResolvedMetadata {
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  year?: number;
  trackNumber?: number;
  totalTracks?: number;
  genre?: string;
  /** The winning candidate, or undefined when nothing cleared the threshold. */
  winner?: MetadataCandidate;
  candidates: MetadataCandidate[];
}

/**
 * Merge provider answers into one result.
 *
 * Identity (title/artist) comes only from a candidate that clears the trust
 * threshold. Softer fields — album, artwork, track number, year — may come from
 * any candidate, because a partially wrong match is still better than an empty
 * field, and the caller decides whether to display them.
 */
export async function resolveMetadata(
  title: string,
  artist = '',
  fallbackCover = '',
  options: LookupOptions = {},
): Promise<ResolvedMetadata> {
  const candidates = await lookupAcrossProviders(title, artist, options);
  const winner = candidates.find((c) => c.confidence >= TRUST_THRESHOLD);

  const merged: ResolvedMetadata = {
    title,
    artist,
    album: '',
    coverUrl: fallbackCover,
    candidates,
    winner,
  };

  for (const c of candidates) {
    if (!merged.album && c.album) merged.album = c.album;
    if (!merged.coverUrl && c.coverUrl) merged.coverUrl = c.coverUrl;
    if (!merged.year && c.year) merged.year = c.year;
    if (!merged.trackNumber && c.trackNumber) merged.trackNumber = c.trackNumber;
    if (!merged.totalTracks && c.totalTracks) merged.totalTracks = c.totalTracks;
    if (!merged.genre && c.genre) merged.genre = c.genre;
  }

  if (winner) {
    merged.title = winner.title || merged.title;
    merged.artist = winner.artist || merged.artist;
  }

  // An album identical to the track title is a single, not an album.
  if (merged.album && normalizeForMatch(merged.album) === normalizeForMatch(merged.title)) {
    merged.album = '';
  }

  return merged;
}
