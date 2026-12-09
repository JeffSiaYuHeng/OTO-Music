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

interface MBGenre {
  name?: string;
  count?: number;
}

interface MBRecording {
  title?: string;
  score?: number;
  length?: number;
  'artist-credit'?: Array<{ name?: string; artist?: { id?: string } }>;
  releases?: MBRelease[];
  genres?: MBGenre[];
  tags?: MBGenre[];
}

interface MBArtist {
  genres?: MBGenre[];
  tags?: MBGenre[];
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

/**
 * Genres for a track, in order of preference:
 *   1. the recording's own genres/tags
 *   2. the artist's genres — far better populated, especially for CJK acts
 *      (陳奕迅 reports cantopop/mandopop even when the recording has nothing)
 *
 * MusicBrainz tags are free-form, so the most-used one is taken rather than the
 * alphabetically first.
 */
async function resolveGenre(recording: MBRecording, artistId: string | undefined): Promise<string | undefined> {
  const topOf = (list?: MBGenre[]): string | undefined => {
    if (!list?.length) return undefined;
    const ranked = [...list].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
    return ranked[0]?.name || undefined;
  };

  const own = topOf(recording.genres) ?? topOf(recording.tags);
  if (own) return own;

  if (!artistId) return undefined;
  const artist = await fetchJson<MBArtist>(`https://musicbrainz.org/ws/2/artist/${artistId}?fmt=json&inc=genres+tags`, 8_000);
  return topOf(artist?.genres) ?? topOf(artist?.tags);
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
    )}&fmt=json&limit=5&inc=genres+tags`;

    const data = await fetchJson<MBResponse>(url, 10_000);
    const first = data?.recordings?.[0];
    if (!first || (first.score ?? 0) < 70) return null;

    const release = pickRelease(first.releases);
    const [cover, genre] = await Promise.all([
      coverFromArchive(release?.id),
      resolveGenre(first, first['artist-credit']?.[0]?.artist?.id),
    ]);

    return {
      title: first.title ?? title,
      artist: first['artist-credit']?.[0]?.name ?? artist,
      album: release?.title ?? '',
      coverUrl: cover,
      year: release?.date ? Number(release.date.slice(0, 4)) : undefined,
      duration: first.length ? Math.round(first.length / 1000) : undefined,
      trackNumber: release?.media?.[0]?.position ?? undefined,
      totalTracks: release?.media?.[0]?.['track-count'] ?? undefined,
      genre,
    };
  },
};
