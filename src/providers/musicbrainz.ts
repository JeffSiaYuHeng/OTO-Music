import { loadSettings } from '../core/settings';
import { fetchJson } from './http';
import type { MetadataProvider, ProviderResult } from './types';

interface MBResponse {
  recordings?: Array<{
    title?: string;
    score?: number;
    length?: number;
    'artist-credit'?: Array<{ name?: string }>;
    releases?: Array<{ title?: string; 'release-group'?: { 'primary-type'?: string } }>;
  }>;
}

export const musicbrainzProvider: MetadataProvider = {
  name: 'musicbrainz',
  enabled: () => loadSettings().musicbrainzEnabled,
  async lookup(title, artist = ''): Promise<ProviderResult | null> {
    const lucene = artist ? `recording:"${title}" AND artist:"${artist}"` : `recording:"${title}"`;
    const url = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(lucene)}&fmt=json&limit=5`;
    const data = await fetchJson<MBResponse>(url);
    const first = data?.recordings?.[0];
    if (!first || (first.score ?? 0) < 70) return null;

    return {
      title: first.title ?? title,
      artist: first['artist-credit']?.[0]?.name ?? artist,
      album: first.releases?.[0]?.title ?? '',
      // MusicBrainz has no artwork API; Cover Art Archive is keyed by release MBID.
      coverUrl: '',
      duration: first.length ? Math.round(first.length / 1000) : undefined,
    };
  },
};
