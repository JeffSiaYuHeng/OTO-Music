import fs from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR } from '../core/config';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import { safeJoin } from '../core/path-guard';
import { resolveMetadata } from '../providers/index';
import { cleanYoutubeTitle, containsChinese, sanitizeFilename, splitArtistTitle } from '../core/text';
import { downloadTrack, detectInputType, type ProgressEvent } from './ytdlp';
import { deriveFilename, writeTags } from './tagger';
import { verifyDownload, type VerifyResult } from './verify';
import { prewarmCoverThumbs } from '../library/thumbs';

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
): Promise<PipelineResult> {
  /**
   * Reject obvious mismatches *before* the file is accepted, so downloadTrack
   * can try another query form or source. The full comparison happens later
   * (after tags are resolved); this gate only needs the cheap signals, and the
   * expected duration is by far the strongest.
   */
  const isDirectUrl =
    inputType === 'youtube' || inputType === 'spotify' || /^https?:\/\//i.test(query.trim());
  const expectedTitle = isDirectUrl ? '' : splitArtistTitle(query.trim()).title || query.trim();
  const source = await downloadTrack(
    query,
    inputType,
    onProgress,
    isDirectUrl
      ? undefined
      : {
          validate: (candidate) => {
            const check = verifyDownload(
              { title: candidate.rawTitle, artist: candidate.uploader, duration: candidate.duration },
              { title: expectedTitle, duration: expectedDuration },
            );
            // Only duration and title failures are fatal here; a differing artist is
            // expected for channel uploads and must not cause a retry storm.
            const fatal = check.problems.filter((p) => !/artist/.test(p));
            return fatal.length === 0;
          },
        },
  );

  onProgress({ message: 'Resolving metadata…', percent: 100 });

  const rawIsChinese = containsChinese(source.rawTitle);
  const fromDownloader = splitArtistTitle(cleanYoutubeTitle(source.rawTitle));
  const fromQuery = splitArtistTitle(query);

  // For a direct YouTube URL the uploader is usually the artist, but on official
  // channels it is a label or channel handle ("Vulgar Savior", "mitsumeband"),
  // which is worse than useless as a filename. Detect that shape and let the
  // provider decide instead.
  const uploader = source.uploader || fromDownloader.artist;
  const uploaderIsChannel = looksLikeChannel(uploader);

  const seedArtist = isDirectUrl
    ? uploaderIsChannel
      ? fromDownloader.artist || uploader
      : uploader
    : fromQuery.artist || fromDownloader.artist;
  const seedTitle = isDirectUrl ? fromDownloader.title : fromQuery.title || fromDownloader.title;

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

  const title = pickTitle(source.rawTitle, meta.title || seedTitle, rawIsChinese && isDirectUrl);

  // iTunes reports the single's name as the album; that is noise, not an album.
  let album = meta.album || '';
  if (album && album.toLowerCase().trim() === title.toLowerCase().trim()) album = '';

  const baseName = deriveFilename(artist, title, source.videoId);

  await fs.mkdir(scope.songsDir, { recursive: true });
  const audioPath = safeJoin(scope.songsDir, `${baseName}.mp3`);
  await fs.copyFile(source.filePath, audioPath);

  let coverFinal: string | undefined;
  const coverFilename = `${baseName}.jpg`;
  if (source.coverPath) {
    coverFinal = safeJoin(scope.songsDir, coverFilename);
    await fs.copyFile(source.coverPath, coverFinal);
  } else if (meta.coverUrl) {
    onProgress({ message: 'Downloading album cover…' });
    const tmpCover = path.join(CACHE_DIR, 'staging', `${sanitizeFilename(baseName)}-${Date.now()}.jpg`);
    await fs.mkdir(path.dirname(tmpCover), { recursive: true });
    if (await fetchCover(meta.coverUrl, tmpCover)) {
      coverFinal = safeJoin(scope.songsDir, coverFilename);
      await fs.copyFile(tmpCover, coverFinal);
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

  // Cleanup staging
  await fs.rm(path.dirname(source.filePath), { recursive: true, force: true }).catch(() => {});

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
