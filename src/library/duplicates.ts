import { normalizeForMatch } from '../core/text';
import type { DuplicateMatch, SongDetail } from '../core/types';

/**
 * Detect likely duplicates for a set of free-text queries. Mirrors the legacy
 * fuzzy containment check but operates on normalised title/artist pairs.
 */
export function findDuplicates(queries: string[], library: SongDetail[]): Record<string, DuplicateMatch[]> {
  const result: Record<string, DuplicateMatch[]> = {};
  for (const raw of queries) {
    const query = normalizeForMatch(raw);
    if (!query) continue;
    const matches: DuplicateMatch[] = [];

    for (const song of library) {
      const haystack = normalizeForMatch(`${song.artist} ${song.title}`);
      const titleOnly = normalizeForMatch(song.title);

      let reason: DuplicateMatch['reason'] | null = null;
      if (haystack === query) reason = 'exact';
      else if (titleOnly && query.includes(titleOnly) && titleOnly.length >= 4) reason = 'title';
      else if (haystack.includes(query) || (query.length >= 4 && query.includes(haystack))) reason = 'title-artist';

      if (reason) matches.push({ filename: song.filename, song, reason });
    }
    if (matches.length) result[raw] = matches.slice(0, 5);
  }
  return result;
}
