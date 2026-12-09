import { loadSettings } from '../core/settings';
import { fetchJson } from './http';
import type { MetadataProvider, ProviderResult } from './types';

interface DeezerResponse {
  data: Array<{
    id?: number;
    title?: string;
    artist?: { name?: string };
    album?: { id?: number; title?: string; cover_xl?: string; cover_big?: string };
    duration?: number;
  }>;
}

interface DeezerAlbum {
  genres?: { data?: Array<{ name?: string }> };
  label?: string;
  /** "YYYY-MM-DD"; the only place Deezer exposes a release year. */
  release_date?: string;
}

export const deezerProvider: MetadataProvider = {
  name: 'deezer',
  enabled: () => loadSettings().deezerEnabled,
  async lookup(title, artist = ''): Promise<ProviderResult | null> {
    const q = encodeURIComponent(artist ? `${artist} ${title}` : title);
    const data = await fetchJson<DeezerResponse>(`https://api.deezer.com/search?q=${q}&limit=10`);
    if (!data?.data?.length) return null;

    const wantTitle = title.toLowerCase();
    const wantArtist = artist.toLowerCase();
    const ranked = data.data
      .map((d) => {
        const t = (d.title ?? '').toLowerCase();
        const a = (d.artist?.name ?? '').toLowerCase();
        let s = 0;
        if (t === wantTitle) s += 60;
        else if (t.includes(wantTitle) || wantTitle.includes(t)) s += 35;
        if (wantArtist) {
          if (a === wantArtist) s += 40;
          else if (a.includes(wantArtist) || wantArtist.includes(a)) s += 20;
        }
        return { d, s };
      })
      .sort((x, y) => y.s - x.s)[0];

    if (!ranked || ranked.s < 30) return null;
    const d = ranked.d;

    // /search omits genre; only the album detail endpoint carries it. That is a
    // second request, so it is best-effort and never blocks the result.
    let genre: string | undefined;
    let year: number | undefined;
    if (d.album?.id) {
      const detail = await fetchJson<DeezerAlbum>(`https://api.deezer.com/album/${d.album.id}`);
      genre = detail?.genres?.data?.[0]?.name || undefined;
      if (detail?.release_date) {
        const y = Number(detail.release_date.slice(0, 4));
        if (Number.isFinite(y) && y > 1900) year = y;
      }
    }

    return {
      title: d.title ?? title,
      artist: d.artist?.name ?? artist,
      album: d.album?.title ?? '',
      coverUrl: d.album?.cover_xl ?? d.album?.cover_big ?? '',
      duration: d.duration,
      genre,
      year,
    };
  },
};
