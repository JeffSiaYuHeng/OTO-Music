import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const inFlightThumbs = new Map<string, Promise<string | null>>();

export function makeThumbHash(relKey: string, mtimeMs: number): string {
  return crypto
    .createHash('sha1')
    .update(`${relKey}|${Math.floor(mtimeMs)}`)
    .digest('hex')
    .slice(0, 20);
}

export async function getOrCreateThumb(
  srcPath: string,
  cacheDir: string,
  relKey: string,
  mtimeMs: number,
  width: number,
  format: 'webp' | 'jpg' = 'webp',
): Promise<string | null> {
  const hash = makeThumbHash(relKey, mtimeMs);
  const dirKey = format === 'jpg' ? `${width}-jpg` : String(width);
  const ext = format === 'jpg' ? 'jpg' : 'webp';
  const quality = format === 'jpg' ? 88 : 80;
  const thumbDir = path.join(cacheDir, 'thumbs', dirKey);
  const thumbPath = path.join(thumbDir, `${hash}.${ext}`);

  try {
    const st = await fsp.stat(thumbPath);
    if (st.isFile() && st.size > 0) return thumbPath;
  } catch {
    // not generated yet
  }

  const existing = inFlightThumbs.get(thumbPath);
  if (existing) return existing;

  const task = (async () => {
    try {
      await fsp.mkdir(thumbDir, { recursive: true });
      const tmpPath = `${thumbPath}.${process.pid}.${Date.now()}.tmp.${ext}`;
      await execFileAsync(
        'vipsthumbnail',
        [srcPath, '-s', `${width}x${width}`, '-c', '-o', `${tmpPath}[Q=${quality}]`],
        { timeout: 10_000 },
      );
      await fsp.rename(tmpPath, thumbPath);
      return thumbPath;
    } catch {
      return null;
    } finally {
      inFlightThumbs.delete(thumbPath);
    }
  })();

  inFlightThumbs.set(thumbPath, task);
  return task;
}

/**
 * Pre-generate standard UI & Lock-Screen thumbnail sizes right after a track
 * downloads so first render never blocks on `vipsthumbnail` process spawning.
 */
export async function prewarmCoverThumbs(
  srcPath: string,
  cacheDir: string,
  relKey: string,
): Promise<void> {
  try {
    const st = await fsp.stat(srcPath);
    if (!st.isFile()) return;
    await Promise.allSettled([
      getOrCreateThumb(srcPath, cacheDir, relKey, st.mtimeMs, 160, 'webp'),
      getOrCreateThumb(srcPath, cacheDir, relKey, st.mtimeMs, 320, 'webp'),
      getOrCreateThumb(srcPath, cacheDir, relKey, st.mtimeMs, 512, 'jpg'),
    ]);
  } catch {
    // non-fatal background optimization
  }
}

const COVER_EXT_SET = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Remove cached thumbnails that no longer correspond to any cover image in `songsDir`.
 */
export async function pruneOrphanThumbs(songsDir: string, cacheDir: string): Promise<number> {
  const thumbsRoot = path.join(cacheDir, 'thumbs');
  let sizeDirs: string[];
  try {
    sizeDirs = await fsp.readdir(thumbsRoot);
  } catch {
    return 0;
  }

  let songEntries: string[];
  try {
    songEntries = await fsp.readdir(songsDir);
  } catch {
    return 0;
  }

  const validHashes = new Set<string>();
  for (const name of songEntries) {
    if (!COVER_EXT_SET.has(path.extname(name).toLowerCase())) continue;
    const st = await fsp.stat(path.join(songsDir, name)).catch(() => null);
    if (st?.isFile()) {
      validHashes.add(makeThumbHash(name, st.mtimeMs));
    }
  }

  let removed = 0;
  for (const dir of sizeDirs) {
    const dirPath = path.join(thumbsRoot, dir);
    const files = await fsp.readdir(dirPath).catch(() => []);
    for (const file of files) {
      const hash = file.replace(/\.[^.]+$/, '');
      if (!validHashes.has(hash)) {
        await fsp.unlink(path.join(dirPath, file)).catch(() => {});
        removed += 1;
      }
    }
  }
  return removed;
}
