import { loadSettings } from '../core/settings';
import { fetchJson } from './http';
import type { MetadataProvider, ProviderResult } from './types';

interface MBRelease {
  id?: string;
  title?: string;
  date?: string;
  'release-group'?: { 'primary-type'?: string };
  'media'?: Array<{ 'track-count'?: number; position?: number }>;
}

interface MBRecording {
  title?: string;
  score?: number;
  length?: number;
  'artist-credit'?: Array<{ name?: string }>;
  releases?: MBRelease[];
}

interface MBResponse {
  recordings?: MBRecording[];
}

interface CaaResponse {
  images?: Array<{
    front?: boolean;
    image?: string;
    thumbnails?: Record<string, string>;
  }>;
}

/**
 * Cover Art Archive is keyed by release MBID, not by recording. MusicBrainz
 * supplies the MBID; the archive supplies the actual bytes. Resolving this was
 * previously missing entirely, so MusicBrainz could never contribute artwork.
 */
async function coverFromArchive(releaseId: string | undefined): Promise<string> {
  if (!releaseId) return '';
  const data = await fetchJson<CaaResponse>(`https://coverartarchive.org/release/${releaseId}`, 8_000);
  const images = data?.images ?? [];
  const front = images.find((img) => img.front) ?? images[0];
  if (!front) return '';
  // Prefer a large thumbnail over the full-size scan.
  return front.thumbnails?.['large'] ?? front.thumbnails?.['500'] ?? front.image ?? '';
}

function pickRelease(releases: MBRelease[] | undefined): MBRelease | undefined {
  if (!releases?.length) return undefined;
  // Prefer an actual album over a single/compilation: that is where track
  // numbers and disc metadata are meaningful.
  return (
    releases.find((r) => r['release-group']?.['primary-type'] === 'Album') ?? releases[0]
  );
}

export const musicbrainzProvider: MetadataProvider = {
  name: 'musicbrainz',
  enabled: () => loadSettings().musicbrainzEnabled,
  async lookup(title, artist = ''): Promise<ProviderResult | null> {
    const parts = [`recording:"${title}"`];
    if (artist) parts.push(`artist:"${artist}"`);
    const url = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(
      parts.join(' AND '),
    )}&fmt=json&limit=5`;

    const data = await fetchJson<MBResponse>(url, 10_000);
    const first = data?.recordings?.[0];
    if (!first || (first.score ?? 0) < 70) return null;

    const release = pickRelease(first.releases);
    const cover = await coverFromArchive(release?.id);

    return {
      title: first.title ?? title,
      artist: first['artist-credit']?.[0]?.name ?? artist,
      album: release?.title ?? '',
      coverUrl: cover,
      year: release?.date ? Number(release.date.slice(0, 4)) : undefined,
      duration: first.length ? Math.round(first.length / 1000) : undefined,
      trackNumber: release?.media?.[0]?.position ?? undefined,
      totalTracks: release?.media?.[0]?.['track-count'] ?? undefined,
    };
  },
};
