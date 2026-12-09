import type { Song } from '../core/types';

export interface InferredGenre {
  id: string;
  genre: string;
  via: 'album' | 'artist';
}

/**
 * Infer missing genres from evidence elsewhere in the library.
 *
 * A record shares one genre across its tracks, so an album that already has a
 * classified track is the strongest signal. The artist is the fallback — weaker,
 * because a single act can span several genres, but still better than nothing
 * and it is what recovers most CJK catalogue entries that the streaming APIs
 * simply do not classify.
 *
 * The most frequent genre among the known siblings wins, so one stray tag
 * cannot redefine a whole album.
 */
export function inferGenres(songs: Song[]): InferredGenre[] {
  const byArtist = new Map<string, Map<string, number>>();
  const byAlbum = new Map<string, Map<string, number>>();

  for (const song of songs) {
    if (!song.genre) continue;

    if (song.artist) {
      const counts = byArtist.get(song.artist) ?? new Map<string, number>();
      counts.set(song.genre, (counts.get(song.genre) ?? 0) + 1);
      byArtist.set(song.artist, counts);
    }
    if (song.album && song.album !== 'Unknown Album') {
      const counts = byAlbum.get(song.album) ?? new Map<string, number>();
      counts.set(song.genre, (counts.get(song.genre) ?? 0) + 1);
      byAlbum.set(song.album, counts);
    }
  }

  function dominant(counts: Map<string, number> | undefined): string | undefined {
    if (!counts || counts.size === 0) return undefined;
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  const out: InferredGenre[] = [];
  for (const song of songs) {
    if (song.genre) continue;

    const albumGenre = song.album !== 'Unknown Album' ? dominant(byAlbum.get(song.album)) : undefined;
    if (albumGenre) {
      out.push({ id: song.id, genre: albumGenre, via: 'album' });
      continue;
    }

    const artistGenre = dominant(byArtist.get(song.artist));
    if (artistGenre) out.push({ id: song.id, genre: artistGenre, via: 'artist' });
  }

  return out;
}
