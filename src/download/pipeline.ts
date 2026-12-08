import fs from 'node:fs/promises';
import path from 'node:path';
import { SONGS_DIR, CACHE_DIR } from '../core/config';
import { resolveMetadata } from '../providers/index';
import { cleanYoutubeTitle, containsChinese, sanitizeFilename, splitArtistTitle } from '../core/text';
import { downloadTrack, detectInputType, type ProgressEvent } from './ytdlp';
import { deriveFilename, writeTags } from './tagger';
import { storage } from '../storage/index';

export interface PipelineResult {
  filename: string;
  title: string;
  artist: string;
  album: string;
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
 * End-to-end: resolve metadata -> download -> rename -> tag -> store.
 * Progress is reported through `onProgress` for the job manager to persist.
 */
export async function runDownloadPipeline(
  query: string,
  inputType: string,
  onProgress: (e: ProgressEvent) => void,
): Promise<PipelineResult> {
  const source = await downloadTrack(query, inputType, onProgress);

  onProgress({ message: 'Resolving metadata…', percent: 100 });

  const rawIsChinese = containsChinese(source.rawTitle);
  const fromDownloader = splitArtistTitle(cleanYoutubeTitle(source.rawTitle));
  const fromQuery = splitArtistTitle(query);

  // For a direct YouTube URL the uploader is authoritative (covers and live
  // versions legitimately differ from the studio artist). For a text search the
  // query itself is the better seed: the channel name is usually noise.
  const isDirectUrl = inputType === 'youtube';
  const seedArtist = isDirectUrl ? source.uploader || fromDownloader.artist : fromQuery.artist || fromDownloader.artist;
  const seedTitle = isDirectUrl ? fromDownloader.title : fromQuery.title || fromDownloader.title;

  const meta = await resolveMetadata(seedTitle || source.rawTitle, seedArtist, source.thumbnail, {
    duration: source.duration,
  });

  const artist = seedArtist || meta.artist || source.uploader;
  const title = pickTitle(source.rawTitle, meta.title || seedTitle, rawIsChinese && isDirectUrl);

  // iTunes reports the single's name as the album; that is noise, not an album.
  let album = meta.album || '';
  if (album && album.toLowerCase().trim() === title.toLowerCase().trim()) album = '';

  const baseName = deriveFilename(artist, title, source.videoId);

  // Move audio + cover into the library through the storage driver so a future
  // R2/S3 backend needs no changes here.
  const audioBuf = await fs.readFile(source.filePath);
  await storage().put(`${baseName}.mp3`, audioBuf, 'audio/mpeg');

  let coverFinal: string | undefined;
  if (source.coverPath) {
    const coverBuf = await fs.readFile(source.coverPath);
    coverFinal = path.join(SONGS_DIR, `${baseName}.jpg`);
    await storage().put(`${baseName}.jpg`, coverBuf, 'image/jpeg');
  } else if (meta.coverUrl) {
    onProgress({ message: 'Downloading album cover…' });
    const tmpCover = path.join(CACHE_DIR, 'staging', `${sanitizeFilename(baseName)}.jpg`);
    await fs.mkdir(path.dirname(tmpCover), { recursive: true });
    if (await fetchCover(meta.coverUrl, tmpCover)) {
      const coverBuf = await fs.readFile(tmpCover);
      await storage().put(`${baseName}.jpg`, coverBuf, 'image/jpeg');
      coverFinal = path.join(SONGS_DIR, `${baseName}.jpg`);
      await fs.unlink(tmpCover).catch(() => {});
    }
  }

  const audioPath = path.join(SONGS_DIR, `${baseName}.mp3`);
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

  onProgress({ message: `Saved as ${baseName}.mp3`, percent: 100 });

  return { filename: `${baseName}.mp3`, title, artist, album };
}

export { detectInputType };
