import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const cache = new Map<string, string | null>();

/** Resolve an external binary: explicit env path wins, then `which`. */
export function resolveBinary(envValue: string | undefined, name: string): string | null {
  const key = `${envValue ?? ''}|${name}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  let found: string | null = null;
  if (envValue && envValue.trim()) {
    const candidate = envValue.trim();
    found = fs.existsSync(candidate) ? candidate : null;
  }
  if (!found) {
    try {
      found = execFileSync('which', [name], { encoding: 'utf-8' }).trim() || null;
    } catch {
      found = null;
    }
  }
  cache.set(key, found);
  return found;
}

export function requireBinary(envValue: string | undefined, name: string): string {
  const p = resolveBinary(envValue, name);
  if (!p) {
    throw new Error(
      `Required binary "${name}" not found. Install it or set ${name.toUpperCase().replace(/-/g, '_')}_PATH.`,
    );
  }
  return p;
}

export function binaryReport(): Record<string, string | null> {
  return {
    'yt-dlp': resolveBinary(process.env.YTDLP_PATH, 'yt-dlp'),
    ffmpeg: resolveBinary(process.env.FFMPEG_PATH, 'ffmpeg'),
    ffprobe: resolveBinary(undefined, 'ffprobe'),
  };
}
