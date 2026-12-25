import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CACHE_DIR, DOWNLOAD_TIMEOUT_MS } from '../core/config';
import { requireBinary } from '../core/binaries';

export interface YtDlpResult {
  videoId: string;
  rawTitle: string;
  uploader: string;
  thumbnail: string;
  trackNumber?: number;
  releaseYear?: string;
  genre?: string;
  duration?: number;
  /** Absolute path of the produced file inside the staging dir. */
  filePath: string;
  /** Absolute path of the produced thumbnail, if any. */
  coverPath?: string;
}

export interface ProgressEvent {
  percent?: number;
  speed?: string;
  eta?: string;
  message?: string;
}

export function detectInputType(query: string): 'youtube' | 'spotify' | 'text' {
  const q = query.trim();
  if (/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(q)) return 'youtube';
  if (/^https?:\/\/(?:open\.)?spotify\.com\//i.test(q)) return 'spotify';
  return 'text';
}

/**
 * Candidate search strings, most specific first.
 *
 * YouTube's search is unforgiving about a title and artist glued together with
 * no space (very common in CJK metadata, e.g. "庸俗救星Vulgar Savior - Marry Me"
 * returns nothing while "Vulgar Savior Marry Me" returns the right video), so a
 * failed search is retried with progressively looser forms before giving up.
 */
export function queryVariants(query: string): string[] {
  const trimmed = query.trim();
  const variants = new Set<string>([trimmed]);

  // Drop bracketed suffixes such as "(Remastered 2011)" or "【Official】".
  const stripped = trimmed.replace(/[([【][^)\]】]*[)\]】]/g, ' ').replace(/\s+/g, ' ').trim();
  if (stripped) variants.add(stripped);

  // Split "Artist - Title" and re-join with a plain space.
  const dash = stripped.indexOf(' - ');
  if (dash > 0) {
    const artist = stripped.slice(0, dash).trim();
    const title = stripped.slice(dash + 3).trim();
    variants.add(`${artist} ${title}`);
    variants.add(`${title} ${artist}`);
    variants.add(title);
  }

  return [...variants].filter(Boolean);
}

function buildTarget(query: string, inputType: string, source: Source): string {
  if (inputType === 'youtube' || /^https?:\/\//.test(query.trim())) return query;
  return `${searchPrefix(source)}${query}`;
}

const PROGRESS_RE = /(?:\[download\]\s*)?([\d.]+)%(?:\s+of\s+\S+)?(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/;

/**
 * Map one yt-dlp output line to a progress event.
 * Returns null for lines that carry nothing worth showing (JSON metadata
 * dumps are consumed separately and must never leak into the UI).
 */
export function parseProgressLine(line: string): ProgressEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) return null;

  const m = PROGRESS_RE.exec(trimmed);
  if (m && Number.isFinite(Number(m[1]))) {
    return {
      percent: Number(m[1]),
      speed: m[2],
      eta: m[3],
      message: trimmed.slice(0, 200),
    };
  }
  return { message: trimmed.slice(0, 200) };
}

/**
 * Download one track to a staging directory using yt-dlp.
 * Resolves with parsed metadata; rejects on failure or timeout.
 */
/** Sources tried in order when a text search returns the wrong recording. */
export type Source = 'youtube' | 'soundcloud';

/**
 * Reject a candidate before accepting it. Returning false makes downloadTrack
 * discard the attempt and move on, so a wrong-but-successful download does not
 * end the search.
 */
export type Validator = (result: YtDlpResult) => boolean;

export class DownloadCancelledError extends Error {
  constructor() {
    super('Download cancelled');
    this.name = 'DownloadCancelledError';
  }
}

export interface DownloadOptions {
  /** Reject a result that does not look like the requested track. */
  validate?: Validator;
  /** Sources to try, in order. Defaults to YouTube then SoundCloud. */
  sources?: Source[];
  /** Optional AbortSignal to kill the running yt-dlp process immediately. */
  signal?: AbortSignal;
}

function searchPrefix(source: Source): string {
  return source === 'soundcloud' ? 'scsearch1:' : 'ytsearch1:';
}

export async function downloadTrack(
  query: string,
  inputType: string,
  onProgress: (e: ProgressEvent) => void,
  options: DownloadOptions = {},
): Promise<YtDlpResult> {
  if (options.signal?.aborted) throw new DownloadCancelledError();

  // A direct URL is unambiguous: fetch exactly it, no searching, no sources.
  if (inputType === 'youtube' || /^https?:\/\//.test(query.trim())) {
    return attemptDownload(query, inputType, query, onProgress, options.validate, 'youtube', options.signal);
  }

  const sources = options.sources ?? (['youtube', 'soundcloud'] as Source[]);
  const variants = queryVariants(query);
  let lastError: unknown = null;
  let rejected = 0;

  // Loosest query first within a source, then move to the next source: a source
  // that cannot find the track at all is more likely to be worth abandoning
  // than one that found the wrong version of it.
  for (const source of sources) {
    for (let i = 0; i < variants.length; i += 1) {
      if (options.signal?.aborted) throw new DownloadCancelledError();
      const variant = variants[i];
      const label = source === 'soundcloud' ? 'SoundCloud' : 'YouTube';
      if (i > 0) onProgress({ message: `${label}: retrying with "${variant}"…` });

      try {
        const result = await attemptDownload(
          variant,
          inputType,
          variant,
          onProgress,
          options.validate,
          source,
          options.signal,
        );
        return result;
      } catch (error) {
        if (error instanceof DownloadCancelledError || options.signal?.aborted) {
          throw new DownloadCancelledError();
        }
        const message = error instanceof Error ? error.message : String(error);

        // "rejected" is our own signal that the download succeeded but the
        // content was wrong; it is worth trying other variants and sources.
        if (message.startsWith('REJECTED:')) {
          rejected += 1;
          onProgress({ message: `${label}: ${message.slice(9).trim()} — trying another` });
        }
        lastError = error;
      }
    }
  }

  if (rejected > 0) {
    throw new Error(
      `Found ${rejected} candidate(s) but none matched the requested track: ` +
        (lastError instanceof Error ? lastError.message.replace('REJECTED:', '').trim() : 'unknown reason'),
    );
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function attemptDownload(
  _query: string,
  inputType: string,
  target: string,
  onProgress: (e: ProgressEvent) => void,
  validate?: Validator,
  source: Source = 'youtube',
  signal?: AbortSignal,
): Promise<YtDlpResult> {
  if (signal?.aborted) throw new DownloadCancelledError();
  const ytdlp = requireBinary(process.env.YTDLP_PATH, 'yt-dlp');
  const ffmpeg = requireBinary(process.env.FFMPEG_PATH, 'ffmpeg');

  const staging = path.join(CACHE_DIR, 'staging', `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
  await fs.mkdir(staging, { recursive: true });

  const args = [
    '--ffmpeg-location',
    path.dirname(ffmpeg),
    '--postprocessor-args',
    'ffmpeg:-threads 1',
    '-x',
    '--audio-format',
    'mp3',
    '--audio-quality',
    '0',
    '--write-thumbnail',
    '--convert-thumbnails',
    'jpg',
    '--no-playlist',
    // A targeted template instead of --print-json: the full JSON dump includes
    // every available format and runs to hundreds of KB per track, which makes
    // line-based extraction fragile and wasteful.
    '--print',
    '%(.{id,title,artist,uploader,channel,thumbnail,track_number,playlist_index,release_year,upload_date,genre,duration})j',
    // `--print` implies `--simulate` in current yt-dlp, which would fetch the
    // metadata and never download the audio. This must follow it.
    '--no-simulate',
    '--newline',
    // Without this yt-dlp hides the progress bar when stdout is not a TTY,
    // which is always the case for a spawned child process.
    '--progress',
    '--no-warnings',
    '-o',
    path.join(staging, '%(id)s.%(ext)s'),
    buildTarget(target, inputType, source),
  ];

  let stdout: string;
  try {
    stdout = await runProcess(ytdlp, args, onProgress, signal);
  } catch (err) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  // The template prints one compact JSON object. Progress lines are filtered
  // out above, so take the last object that parses rather than assuming the
  // first brace-delimited line is valid.
  const candidates = stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'));

  let info: Record<string, unknown> | null = null;
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    try {
      info = JSON.parse(candidates[i]) as Record<string, unknown>;
      break;
    } catch {
      /* not the metadata line */
    }
  }

  if (!info) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw new Error('yt-dlp produced no metadata JSON');
  }
  const parsed = info;

  const videoId = String(parsed.id ?? '');
  const filePath = path.join(staging, `${videoId}.mp3`);

  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw new Error('yt-dlp did not produce an mp3 file');
  }

  const jpgPath = path.join(staging, `${videoId}.jpg`);
  const hasJpg = await fs.stat(jpgPath).catch(() => null);

  const uploadDate = String(parsed.upload_date ?? '');

  const result: YtDlpResult = {
    videoId,
    rawTitle: String(parsed.title ?? ''),
    uploader: String(parsed.artist ?? parsed.uploader ?? parsed.channel ?? ''),
    thumbnail: String(parsed.thumbnail ?? ''),
    trackNumber: Number(parsed.track_number ?? parsed.playlist_index ?? 0) || undefined,
    releaseYear: (parsed.release_year ? String(parsed.release_year) : uploadDate.slice(0, 4)) || undefined,
    genre: parsed.genre ? String(parsed.genre) : undefined,
    duration: parsed.duration ? Math.round(Number(parsed.duration)) : undefined,
    filePath,
    coverPath: hasJpg ? jpgPath : undefined,
  };

  /**
   * A rejected candidate is not a download failure: it means the search found a
   * different recording. Throw a recognisable marker so downloadTrack can try
   * the next query form or source, and delete the staged file so rejected audio
   * never reaches the library.
   */
  if (validate && !validate(result)) {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw new Error(`REJECTED: "${result.rawTitle}" does not match the requested track`);
  }

  return result;
}

function runProcess(
  bin: string,
  args: string[],
  onProgress: (e: ProgressEvent) => void,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DownloadCancelledError());
      return;
    }

    const child = spawn(bin, args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Lower CPU priority so background downloads/ffmpeg never starve audio streaming.
    if (child.pid) {
      try { os.setPriority(child.pid, 10); } catch { /* ignore */ }
    }

    let out = '';
    let err = '';
    let settled = false;
    // yt-dlp writes progress to stderr using \r, so chunks must be buffered
    // per stream and split on either \n or \r — otherwise partial lines are
    // emitted as garbage.
    const tails: Record<'out' | 'err', string> = { out: '', err: '' };

    const cleanup = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      child.kill('SIGTERM');
      reject(new DownloadCancelledError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      child.kill('SIGTERM');
      reject(new Error(`Download timed out after ${DOWNLOAD_TIMEOUT_MS} ms`));
    }, DOWNLOAD_TIMEOUT_MS);

    const handleLine = (line: string) => {
      const event = parseProgressLine(line);
      if (event) onProgress(event);
    };

    const bufferedOn = (chunk: Buffer, sink: 'out' | 'err') => {
      const text = chunk.toString('utf-8');
      if (sink === 'out') out += text;
      else err += text;

      const combined = tails[sink] + text;
      const parts = combined.split(/\r\n|\r|\n/);
      tails[sink] = parts.pop() ?? '';
      for (const line of parts) handleLine(line);
    };

    child.stdout.on('data', (c: Buffer) => bufferedOn(c, 'out'));
    child.stderr.on('data', (c: Buffer) => bufferedOn(c, 'err'));

    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(e);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      for (const sink of ['out', 'err'] as const) {
        if (tails[sink]) handleLine(tails[sink]);
      }
      if (code === 0) resolve(out);
      else reject(new Error(`yt-dlp exited with code ${code}: ${err.slice(-500)}`));
    });
  });
}
