import type { Song } from '../core/types';

export interface Group {
  /** Stable key: the album name, or the artist name. */
  key: string;
  /** Display name. */
  name: string;
  /** Secondary line: track count, or the artist for an album. */
  detail: string;
  /** Representative cover: the first track that has artwork. */
  coverUrl: string;
  /** Most common year among the group's tracks. */
  year?: number;
  songs: Song[];
}

function mostCommonYear(songs: Song[]): number | undefined {
  const counts = new Map<number, number>();
  for (const s of songs) if (s.year) counts.set(s.year, (counts.get(s.year) ?? 0) + 1);
  let best: number | undefined;
  let bestCount = 0;
  for (const [year, count] of counts) {
    if (count > bestCount) {
      best = year;
      bestCount = count;
    }
  }
  return best;
}

function coverOf(songs: Song[]): string {
  return songs.find((s) => s.coverUrl)?.coverUrl ?? '';
}

/**
 * Group tracks by album.
 *
 * "Unknown Album" is not a real album, so those tracks are grouped per artist
 * instead — otherwise one bucket holds several hundred unrelated songs and the
 * view is useless.
 *
 * Albums whose tracks disagree on the artist are keyed as "artist — album",
 * because "BOSSA NOVA" exists for more than one act.
 */
export function groupByAlbum(songs: Song[]): Group[] {
  const buckets = new Map<string, Song[]>();

  for (const song of songs) {
    const isUnknown = !song.album || song.album === 'Unknown Album';
    const key = isUnknown ? `unknown::${song.artist}` : song.album;
    const list = buckets.get(key) ?? [];
    list.push(song);
    buckets.set(key, list);
  }

  return [...buckets.entries()]
    .map(([key, list]) => {
      // Sort a real album by its track numbers; a "per artist" bucket by title.
      const isAlbum = !key.startsWith('unknown::');
      const ordered = [...list].sort((a, b) =>
        isAlbum
          ? (a.trackNumber ?? 999) - (b.trackNumber ?? 999) || a.title.localeCompare(b.title)
          : a.title.localeCompare(b.title),
      );

      const artists = [...new Set(ordered.map((s) => s.artist))];
      const name = isAlbum ? key : `${artists[0]} — singles`;

      return {
        key,
        name,
        detail:
          artists.length > 1
            ? `${artists.length} artists · ${ordered.length} tracks`
            : `${ordered.length} ${ordered.length === 1 ? 'track' : 'tracks'}`,
        coverUrl: coverOf(ordered),
        year: mostCommonYear(ordered),
        songs: ordered,
      } satisfies Group;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Group tracks by artist, sorted alphabetically. */
export function groupByArtist(songs: Song[]): Group[] {
  const buckets = new Map<string, Song[]>();
  for (const song of songs) {
    const key = song.artist || 'Unknown Artist';
    const list = buckets.get(key) ?? [];
    list.push(song);
    buckets.set(key, list);
  }

  return [...buckets.entries()]
    .map(([name, list]) => {
      const ordered = [...list].sort(
        (a, b) => a.album.localeCompare(b.album) || (a.trackNumber ?? 999) - (b.trackNumber ?? 999),
      );
      const albums = new Set(ordered.map((s) => s.album).filter((a) => a && a !== 'Unknown Album'));
      return {
        key: name,
        name,
        detail: `${albums.size || ordered.length} ${albums.size === 1 ? 'album' : 'albums'} · ${ordered.length} tracks`,
        coverUrl: coverOf(ordered),
        year: mostCommonYear(ordered),
        songs: ordered,
      } satisfies Group;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Case-insensitive search across title, artist and album. */
export function filterSongs(songs: Song[], query: string): Song[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return songs;
  return songs.filter((s) => `${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(needle));
}

/** Filter groups by their name, keeping groups that still have matches. */
export function filterGroups(groups: Group[], query: string): Group[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return groups;
  return groups.filter((g) => `${g.name} ${g.songs[0]?.artist ?? ''}`.toLowerCase().includes(needle));
}
