import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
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

function buildTarget(query: string, inputType: string): string {
  if (inputType === 'youtube') return query;
  return `ytsearch1:${query}`;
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
export async function downloadTrack(
  query: string,
  inputType: string,
  onProgress: (e: ProgressEvent) => void,
): Promise<YtDlpResult> {
  if (inputType === 'youtube') {
    return attemptDownload(query, inputType, query, onProgress);
  }

  // Text searches are retried against progressively looser query forms; only
  // the final failure is surfaced.
  const variants = queryVariants(query);
  let lastError: unknown = null;

  for (let i = 0; i < variants.length; i += 1) {
    const variant = variants[i];
    if (i > 0) onProgress({ message: `Retrying with "${variant}"…` });
    try {
      return await attemptDownload(variant, inputType, variant, onProgress);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function attemptDownload(
  _query: string,
  inputType: string,
  target: string,
  onProgress: (e: ProgressEvent) => void,
): Promise<YtDlpResult> {
  const ytdlp = requireBinary(process.env.YTDLP_PATH, 'yt-dlp');
  const ffmpeg = requireBinary(process.env.FFMPEG_PATH, 'ffmpeg');

  const staging = path.join(CACHE_DIR, 'staging', `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
  await fs.mkdir(staging, { recursive: true });

  const args = [
    '--ffmpeg-location',
    path.dirname(ffmpeg),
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
    buildTarget(target, inputType),
  ];

  const stdout = await runProcess(ytdlp, args, onProgress);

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

  if (!info) throw new Error('yt-dlp produced no metadata JSON');
  const parsed = info;

  const videoId = String(parsed.id ?? '');
  const filePath = path.join(staging, `${videoId}.mp3`);

  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat) throw new Error('yt-dlp did not produce an mp3 file');

  const jpgPath = path.join(staging, `${videoId}.jpg`);
  const hasJpg = await fs.stat(jpgPath).catch(() => null);

  const uploadDate = String(parsed.upload_date ?? '');

  return {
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
}

function runProcess(
  bin: string,
  args: string[],
  onProgress: (e: ProgressEvent) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let out = '';
    let err = '';
    let settled = false;
    // yt-dlp writes progress to stderr using \r, so chunks must be buffered
    // per stream and split on either \n or \r — otherwise partial lines are
    // emitted as garbage.
    const tails: Record<'out' | 'err', string> = { out: '', err: '' };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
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
      clearTimeout(timer);
      reject(e);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const sink of ['out', 'err'] as const) {
        if (tails[sink]) handleLine(tails[sink]);
      }
      if (code === 0) resolve(out);
      else reject(new Error(`yt-dlp exited with code ${code}: ${err.slice(-500)}`));
    });
  });
}
