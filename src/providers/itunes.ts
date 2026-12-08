import { loadSettings } from '../core/settings';
import { fetchJson } from './http';
import type { MetadataProvider, ProviderResult } from './types';

interface ITunesResponse {
  results: Array<{
    wrapperType?: string;
    trackName?: string;
    artistName?: string;
    collectionName?: string;
    artworkUrl100?: string;
    releaseDate?: string;
    trackTimeMillis?: number;
    trackNumber?: number;
    trackCount?: number;
    primaryGenreName?: string;
  }>;
}

function score(result: NonNullable<ITunesResponse['results']>[number], title: string, artist: string): number {
  const t = (result.trackName ?? '').toLowerCase();
  const a = (result.artistName ?? '').toLowerCase();
  const wantTitle = title.toLowerCase();
  const wantArtist = artist.toLowerCase();

  let s = 0;
  if (t === wantTitle) s += 60;
  else if (t.includes(wantTitle) || wantTitle.includes(t)) s += 35;
  if (wantArtist) {
    if (a === wantArtist) s += 40;
    else if (a.includes(wantArtist) || wantArtist.includes(a)) s += 20;
  }
  if (result.wrapperType === 'track') s += 5;
  return s;
}

export const itunesProvider: MetadataProvider = {
  name: 'itunes',
  enabled: () => true,
  async lookup(title, artist = ''): Promise<ProviderResult | null> {
    const { itunesCountry } = loadSettings();
    const term = encodeURIComponent(artist ? `${artist} ${title}` : title);
    const url = `https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=10&country=${itunesCountry}`;
    const data = await fetchJson<ITunesResponse>(url);
    if (!data?.results?.length) return null;

    const best = data.results
      .map((r) => ({ r, s: score(r, title, artist) }))
      .sort((x, y) => y.s - x.s)[0];

    if (!best || best.s < 30) return null;
    const r = best.r;
    return {
      title: r.trackName ?? title,
      artist: r.artistName ?? artist,
      album: r.collectionName ?? '',
      coverUrl: (r.artworkUrl100 ?? '').replace('100x100', '600x600'),
      year: r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined,
      duration: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : undefined,
      trackNumber: r.trackNumber,
      totalTracks: r.trackCount,
      genre: r.primaryGenreName,
    };
  },
};
