import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Absolute project root, anchored to this file so cwd drift cannot break paths. */
export const PROJECT_ROOT = path.resolve(here, '../..').replace(/\/$/, '');

function resolveFromRoot(envValue: string | undefined, fallback: string): string {
  if (envValue && envValue.trim()) return path.resolve(envValue.trim());
  return path.join(PROJECT_ROOT, fallback);
}

/** Where audio + cover files live. Excluded from git. */
export const SONGS_DIR = resolveFromRoot(process.env.OTO_SONGS_DIR, 'data/songs');

/** Transient workspace: temp downloads, generated catalog, task journal. */
export const CACHE_DIR = resolveFromRoot(process.env.OTO_CACHE_DIR, '.cache');

/** Generated library catalog served to the client. */
export const CATALOG_FILE = path.join(CACHE_DIR, 'catalog.json');

/** Persisted active/queued download journal for auto-resume across restarts. */
export const DOWNLOAD_QUEUE_FILE = path.join(CACHE_DIR, 'download-queue.json');

/** Persistent settings incl. access token. */
export const SETTINGS_FILE = path.join(PROJECT_ROOT, '.settings.json');

/** Uploaded-but-unprocessed staging area. */
export const UPLOAD_DIR = path.join(CACHE_DIR, 'uploads');

export const PORT = Number(process.env.PORT ?? 3400);
export const HOSTNAME = process.env.HOSTNAME ?? '0.0.0.0';

export const DOWNLOAD_TIMEOUT_MS = Number(process.env.DOWNLOAD_TIMEOUT_MS ?? 180_000);
export const MAX_CONCURRENT_DOWNLOADS = Number(process.env.MAX_CONCURRENT_DOWNLOADS ?? 2);

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.flac', '.wav', '.ogg', '.opus']);
export const COVER_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

/** Characters legal in a cross-platform file name after sanitising. */
export const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;
export const MAX_FILENAME_LENGTH = 180;
