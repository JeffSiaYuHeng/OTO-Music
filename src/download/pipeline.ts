import fs from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR } from '../core/config';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import { safeJoin } from '../core/path-guard';
import { resolveMetadata } from '../providers/index';
import { cleanYoutubeTitle, containsChinese, sanitizeFilename, splitArtistTitle } from '../core/text';
import type { DownloadCandidate } from '../core/types';
import {
  DownloadCancelledError,
  downloadTrack,
  detectInputType,
  type ProgressEvent,
  type YtDlpResult,
} from './ytdlp';
import { resolveSpotifyTrack, searchCandidates } from './candidates';
import { deriveFilename, writeTags } from './tagger';
import { verifyDownload, type VerifyResult } from './verify';
import { prewarmCoverThumbs } from '../library/thumbs';

export class NeedsSelectionError extends Error {
  readonly candidates: DownloadCandidate[];
  readonly resolvedQuery?: string;

  constructor(candidates: DownloadCandidate[], resolvedQuery?: string, message?: string) {
    super(message || 'Multiple or uncertain sources found — please choose one');
    this.name = 'NeedsSelectionError';
    this.candidates = candidates;
    this.resolvedQuery = resolvedQuery;
  }
}

export interface PipelineResult {
  filename: string;
  title: string;
  artist: string;
  album: string;
  /** Present when the post-download sanity check found a mismatch. */
  verification?: VerifyResult;
}

async function fetchCover(url: string, destPath: string): Promise<boolean> {
  if (!url) return false;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 512) return false;
    await fs.writeFile(destPath, buf);
    return true;
  } catch {
    return false;
  }
}

function pickTitle(rawTitle: string, candidateTitle: string, rawIsChinese: boolean): string {
  // Prefer a Chinese title when the source title was Chinese; otherwise trust the provider.
  if (rawIsChinese && !containsChinese(candidateTitle)) return cleanYoutubeTitle(rawTitle);
  return candidateTitle || cleanYoutubeTitle(rawTitle);
}


/**
 * Does this string look like a channel handle rather than a performing act?
 *
 * YouTube uploader names come in a few recognisable shapes: "mitsumeband",
 * "Vulgar Savior" (a label), "某某 Official Channel", "Artist - Topic",
 * "artistVEVO", and all-lowercase run-together handles. A real band name can
 * match too ("The Band"), so this only ever *enables* a provider override; it
 * never blocks the uploader when no better name is found.
 */
export function looksLikeChannel(name: string): boolean {
  const value = name.trim();
  if (!value) return false;

  // Explicit markers. "music" alone is excluded because it is part of real act
  // names (Bethel Music, Modern Sky Music); only the fuller phrases count.
  if (/\b(official|channel|records|entertainment|vevo|topic)\b/i.test(value)) return true;
  if (/\b(official|channel|records)\s*$/i.test(value)) return true;
  if (/vevo$/i.test(value)) return true;

  // A single run-together lowercase token with no spaces reads like a handle
  // ("mitsumeband", "lofiradiance"). Two or more words read like a name.
  if (!/\s/.test(value) && /^[a-z0-9]+$/.test(value) && value.length >= 6) return true;

  return false;
}

/**
 * End-to-end: resolve metadata -> download -> rename -> tag -> store.
 * Progress is reported through `onProgress` for the job manager to persist.
 */
export async function runDownloadPipeline(
  query: string,
  inputType: string,
  onProgress: (e: ProgressEvent) => void,
  expectedDuration?: number,
  scope: UserScope = DEFAULT_SCOPE,
  options?: { directUrl?: string; signal?: AbortSignal },
): Promise<PipelineResult> {
  const signal = options?.signal;
  if (signal?.aborted) throw new DownloadCancelledError();
  const directUrl = options?.directUrl?.trim() || '';
  const isSpotifyUrl = !directUrl && inputType === 'spotify';
  let effectiveQuery = query.trim();
  let effectiveInputType = inputType;

  if (isSpotifyUrl) {
    onProgress({ message: 'Resolving Spotify track…' });
    const resolved = await resolveSpotifyTrack(effectiveQuery);
    if (!resolved?.query) {
      throw new Error('Could not resolve Spotify link — try searching by song title or pasting a YouTube URL');
    }
    effectiveQuery = resolved.query;
    effectiveInputType = 'text';
    onProgress({ message: `Resolved Spotify: ${effectiveQuery}` });
  }

  const isDirectUrl =
    Boolean(directUrl) ||
    effectiveInputType === 'youtube' ||
    /^https?:\/\//i.test(effectiveQuery);

  let source: YtDlpResult;

  if (isDirectUrl) {
    const targetUrl = directUrl || effectiveQuery;
    source = await downloadTrack(targetUrl, 'youtube', onProgress, { signal });
  } else {
    // Fast pre-search: fetch lightweight metadata for Top 5 YouTube + Top 3 SoundCloud
    // BEFORE downloading a single byte of audio.
    onProgress({ message: 'Searching best audio source…' });
    const candidates = await searchCandidates(effectiveQuery, {
      expectedDuration,
      limitYt: 5,
      limitSc: 3,
    });
    if (signal?.aborted) throw new DownloadCancelledError();

    const isHighConfidence = (c: DownloadCandidate | undefined): c is DownloadCandidate =>
      Boolean(c && c.score >= 52 && (c.duration === 0 || (c.duration >= 45 && c.duration <= 20 * 60)));

    if (candidates.length > 0) {
      const autoPicks = candidates.filter((c) => isHighConfidence(c)).slice(0, 2);
      if (autoPicks.length === 0) {
        // Uncertain match (e.g. only covers/lives/MV with long intro): let the user pick!
        throw new NeedsSelectionError(candidates, effectiveQuery);
      }

      let downloaded: YtDlpResult | null = null;
      let lastErr: unknown = null;
      for (const pick of autoPicks) {
        if (signal?.aborted) throw new DownloadCancelledError();
        try {
          onProgress({
            message: `Downloading from ${pick.source === 'soundcloud' ? 'SoundCloud' : 'YouTube'}: ${pick.title}`,
          });
          downloaded = await downloadTrack(pick.url, 'youtube', onProgress, { signal });
          break;
        } catch (err) {
          if (err instanceof DownloadCancelledError || signal?.aborted) {
            throw new DownloadCancelledError();
          }
          lastErr = err;
        }
      }

      if (!downloaded) {
        if (candidates.length > 1) {
          throw new NeedsSelectionError(
            candidates,
            effectiveQuery,
            lastErr instanceof Error ? lastErr.message : 'Auto-selected source failed — choose another',
          );
        }
        throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
      }
      source = downloaded;
    } else {
      // Fallback to legacy yt-dlp search loop if flat search returned nothing
      const expectedTitle = splitArtistTitle(effectiveQuery).title || effectiveQuery;
      source = await downloadTrack(effectiveQuery, effectiveInputType, onProgress, {
        signal,
        validate: (candidate) => {
          const check = verifyDownload(
            { title: candidate.rawTitle, artist: candidate.uploader, duration: candidate.duration },
            { title: expectedTitle, duration: expectedDuration },
          );
          const fatal = check.problems.filter((p) => !/artist/.test(p));
          return fatal.length === 0;
        },
      });
    }
  }

  onProgress({ message: 'Resolving metadata…', percent: 100 });

  const rawIsChinese = containsChinese(source.rawTitle);
  const fromDownloader = splitArtistTitle(cleanYoutubeTitle(source.rawTitle));
  const queryIsText = !/^https?:\/\//i.test(effectiveQuery);
  const fromQuery = queryIsText ? splitArtistTitle(effectiveQuery) : { artist: '', title: '' };

  // For a direct YouTube URL without a text query, the uploader is usually the artist,
  // unless it looks like a channel handle ("Vulgar Savior", "mitsumeband").
  const useUrlMetadata = !queryIsText;
  const uploader = source.uploader || fromDownloader.artist;
  const uploaderIsChannel = looksLikeChannel(uploader);

  const seedArtist = useUrlMetadata
    ? uploaderIsChannel
      ? fromDownloader.artist || uploader
      : uploader
    : fromQuery.artist || fromDownloader.artist;
  const seedTitle = useUrlMetadata ? fromDownloader.title : fromQuery.title || fromDownloader.title;

  const meta = await resolveMetadata(seedTitle || source.rawTitle, seedArtist, source.thumbnail, {
    duration: source.duration,
  });

  /**
   * The uploader wins by default, because for a cover or a live take the
   * channel is the only authority. Two exceptions:
   *   - it looks like a channel/label handle, and a provider offered a name
   *   - the title matched a provider strongly and its artist disagrees
   */
  const artist =
    (uploaderIsChannel && meta.artist && !looksLikeChannel(meta.artist) ? meta.artist : '') ||
    seedArtist ||
    meta.artist ||
    uploader;

  const title = pickTitle(source.rawTitle, meta.title || seedTitle, rawIsChinese && useUrlMetadata);

  // iTunes reports the single's name as the album; that is noise, not an album.
  let album = meta.album || '';
  if (album && album.toLowerCase().trim() === title.toLowerCase().trim()) album = '';

  const baseName = deriveFilename(artist, title, source.videoId);

  let coverFinal: string | undefined;
  const coverFilename = `${baseName}.jpg`;
  const audioPath = safeJoin(scope.songsDir, `${baseName}.mp3`);
  try {
    await fs.mkdir(scope.songsDir, { recursive: true });
    await fs.copyFile(source.filePath, audioPath);

    if (source.coverPath) {
      coverFinal = safeJoin(scope.songsDir, coverFilename);
      await fs.copyFile(source.coverPath, coverFinal);
    } else if (meta.coverUrl) {
      onProgress({ message: 'Downloading album cover…' });
      const tmpCover = path.join(CACHE_DIR, 'staging', `${sanitizeFilename(baseName)}-${Date.now()}.jpg`);
      await fs.mkdir(path.dirname(tmpCover), { recursive: true });
      try {
        if (await fetchCover(meta.coverUrl, tmpCover)) {
          coverFinal = safeJoin(scope.songsDir, coverFilename);
          await fs.copyFile(tmpCover, coverFinal);
        }
      } finally {
        await fs.unlink(tmpCover).catch(() => {});
      }
    }
    if (coverFinal) {
      void prewarmCoverThumbs(coverFinal, scope.cacheDir, coverFilename);
    }
    await writeTags(audioPath, {
      title,
      artist: artist || 'Unknown Artist',
      album,
      // Provider track numbers beat the downloader's playlist index.
      track: meta.trackNumber ?? source.trackNumber,
      totalTracks: meta.totalTracks,
      year: meta.year ? String(meta.year) : source.releaseYear,
      genre: meta.genre ?? source.genre,
      coverPath: coverFinal,
    });
  } finally {
    // Always cleanup staging even if copy/tagging fails
    await fs.rm(path.dirname(source.filePath), { recursive: true, force: true }).catch(() => {});
  }

  /**
   * Sanity-check what actually landed. A text search can silently return a
   * different recording with the same title — this is how a Malay song ended up
   * filed as 庸俗救星's "Marry Me". The file is kept either way; the reason is
   * reported so it can be fixed rather than discovered weeks later.
   */
  const verification = verifyDownload(
    { title: source.rawTitle || title, artist: uploader, duration: source.duration },
    { title: seedTitle || title, artist: seedArtist, duration: expectedDuration ?? source.duration },
  );

  // Compare against the requested duration too, when the caller supplied one
  // (the API accepts a `duration` hint from a playlist export).
  if (!verification.ok) {
    onProgress({ message: `⚠ ${verification.problems.join('; ')}`, percent: 100 });
  }

  onProgress({ message: `Saved as ${baseName}.mp3`, percent: 100 });

  return { filename: `${baseName}.mp3`, title, artist, album, verification };
}

export { detectInputType };
