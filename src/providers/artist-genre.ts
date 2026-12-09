import { fetchJson } from './http';
import { normalizeForMatch } from '../core/text';

interface MBArtistHit {
  name?: string;
  score?: number;
  genres?: Array<{ name?: string; count?: number }>;
  tags?: Array<{ name?: string; count?: number }>;
}

interface MBArtistSearch {
  artists?: MBArtistHit[];
}

/**
 * Genre for an artist, from MusicBrainz's artist entity.
 *
 * Track-level providers frequently fail on CJK catalogue data (Deezer files
 * Jay Chou's albums with an empty genre array), but the artist entity usually
 * carries community tags. This is a last-resort fallback used only when no
 * track-level candidate supplied a genre.
 *
 * Results are memoised per normalised artist name: a 1200-track library has
 * ~738 artists, and MusicBrainz rate-limits at roughly one request per second.
 */
const cache = new Map<string, Promise<string | undefined>>();
const lastCall = { at: 0 };

async function throttle(): Promise<void> {
  const elapsed = Date.now() - lastCall.at;
  if (elapsed < 1100) await new Promise((r) => setTimeout(r, 1100 - elapsed));
  lastCall.at = Date.now();
}

function rank(list?: Array<{ name?: string; count?: number }>): string | undefined {
  if (!list?.length) return undefined;
  // Prefer a real genre over a decade/era tag such as "1990s".
  const usable = list.filter((t) => t.name && !/^\d{4}s$/.test(t.name));
  const pool = usable.length ? usable : list;
  return [...pool].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0]?.name || undefined;
}

export function artistGenre(artist: string): Promise<string | undefined> {
  const key = normalizeForMatch(artist);
  if (!key) return Promise.resolve(undefined);

  const hit = cache.get(key);
  if (hit) return hit;

  const pending = (async () => {
    await throttle();
    const url = `https://musicbrainz.org/ws/2/artist?query=${encodeURIComponent(
      `artist:"${artist}"`,
    )}&fmt=json&limit=3&inc=genres+tags`;

    const data = await fetchJson<MBArtistSearch>(url, 8_000);
    // Only trust a confident name match; a fuzzy hit would tag the wrong act.
    const best = data?.artists?.find((a) => (a.score ?? 0) >= 90);
    if (!best) return undefined;
    return rank(best.genres) ?? rank(best.tags);
  })();

  cache.set(key, pending);
  return pending;
}

/** Exposed for tests: clear memoised lookups. */
export function clearArtistGenreCache(): void {
  cache.clear();
}
