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
    '--print-json',
    '--newline',
    // Without this yt-dlp hides the progress bar when stdout is not a TTY,
    // which is always the case for a spawned child process.
    '--progress',
    '--no-warnings',
    '-o',
    path.join(staging, '%(id)s.%(ext)s'),
    buildTarget(query, inputType),
  ];

  const stdout = await runProcess(ytdlp, args, onProgress);

  const jsonLine = stdout
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{'))
    .pop();

  if (!jsonLine) throw new Error('yt-dlp produced no metadata JSON');
  const info = JSON.parse(jsonLine) as Record<string, unknown>;

  const videoId = String(info.id ?? '');
  const filePath = path.join(staging, `${videoId}.mp3`);

  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat) throw new Error('yt-dlp did not produce an mp3 file');

  const jpgPath = path.join(staging, `${videoId}.jpg`);
  const hasJpg = await fs.stat(jpgPath).catch(() => null);

  const uploadDate = String(info.upload_date ?? '');

  return {
    videoId,
    rawTitle: String(info.title ?? ''),
    uploader: String(info.artist ?? info.uploader ?? info.channel ?? ''),
    thumbnail: String(info.thumbnail ?? ''),
    trackNumber: Number(info.track_number ?? info.playlist_index ?? 0) || undefined,
    releaseYear: (info.release_year ? String(info.release_year) : uploadDate.slice(0, 4)) || undefined,
    genre: info.genre ? String(info.genre) : undefined,
    duration: info.duration ? Math.round(Number(info.duration)) : undefined,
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
