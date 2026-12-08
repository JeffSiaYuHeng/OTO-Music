import { itunesProvider } from './itunes';
import { deezerProvider } from './deezer';
import { musicbrainzProvider } from './musicbrainz';
import { normalizeForMatch } from '../core/text';
import type { MetadataCandidate, MetadataProvider, ProviderResult } from './types';

export const PROVIDERS: MetadataProvider[] = [itunesProvider, deezerProvider, musicbrainzProvider];

function scoreCandidate(result: ProviderResult, title: string, artist: string): number {
  const t = normalizeForMatch(result.title);
  const a = normalizeForMatch(result.artist);
  const wantT = normalizeForMatch(title);
  const wantA = normalizeForMatch(artist);

  let score = 0;
  if (t === wantT) score += 60;
  else if (t.includes(wantT) || wantT.includes(t)) score += 35;
  if (wantA) {
    if (a === wantA) score += 30;
    else if (a.includes(wantA) || wantA.includes(a)) score += 15;
  }
  if (result.coverUrl) score += 10;
  return score;
}

/**
 * Query every enabled provider in parallel, merge the best answer per provider,
 * then rank. Never throws: a failing provider is simply absent from the result.
 */
export async function lookupAcrossProviders(title: string, artist = ''): Promise<MetadataCandidate[]> {
  const active = PROVIDERS.filter((p) => p.enabled());
  const settled = await Promise.allSettled(active.map((p) => p.lookup(title, artist)));

  const candidates: MetadataCandidate[] = [];
  settled.forEach((outcome, i) => {
    if (outcome.status !== 'fulfilled' || !outcome.value) return;
    const provider = active[i];
    const value = outcome.value;
    candidates.push({
      provider: provider.name as MetadataCandidate['provider'],
      title: value.title,
      artist: value.artist,
      album: value.album,
      coverUrl: value.coverUrl,
      score: scoreCandidate(value, title, artist),
    });
  });

  return candidates.sort((a, b) => b.score - a.score);
}

/**
 * Best-effort merge: prefer the highest-scoring candidate but fill any gaps
 * (e.g. MusicBrainz has album but no artwork) from the runners-up.
 */
export async function resolveMetadata(
  title: string,
  artist = '',
  fallbackCover = '',
): Promise<{ title: string; artist: string; album: string; coverUrl: string }> {
  const candidates = await lookupAcrossProviders(title, artist);
  const merged = { title, artist, album: '', coverUrl: fallbackCover };

  for (const c of candidates) {
    if (!merged.album && c.album) merged.album = c.album;
    if (!merged.coverUrl && c.coverUrl) merged.coverUrl = c.coverUrl;
  }
  const best = candidates[0];
  if (best && best.score >= 60) {
    merged.title = best.title || merged.title;
    merged.artist = best.artist || merged.artist;
  }
  return merged;
}
