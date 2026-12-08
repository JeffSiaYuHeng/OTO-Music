import fs from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR } from '../core/config';

const FILE = path.join(CACHE_DIR, 'playlists.json');

export type PlaylistMap = Record<string, string[]>;

/**
 * Playlists are stored as `{ name: [songId, ...] }`.
 *
 * They live next to the catalog rather than in git: a playlist is user data,
 * not source, and the ids are derived from filenames that change when a track
 * is retagged.
 */
export async function readPlaylists(): Promise<PlaylistMap> {
  try {
    const raw = await fs.readFile(FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: PlaylistMap = {};
    for (const [name, ids] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(ids)) out[name] = ids.filter((id): id is string => typeof id === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

export async function writePlaylists(next: PlaylistMap): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(FILE, `${JSON.stringify(next, null, 2)}\n`);
}
