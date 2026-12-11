import fs from 'node:fs/promises';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';

export type PlaylistMap = Record<string, string[]>;

/**
 * Playlists are stored per-user as `{ name: [songId, ...] }`.
 */
export async function readPlaylists(scope: UserScope = DEFAULT_SCOPE): Promise<PlaylistMap> {
  try {
    const raw = await fs.readFile(scope.playlistsFile, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: PlaylistMap = {};
    for (const [name, ids] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(ids)) {
        out[name] = ids.filter((id): id is string => typeof id === 'string');
      }
    }
    return out;
  } catch {
    return {};
  }
}

export async function writePlaylists(
  playlists: PlaylistMap,
  scope: UserScope = DEFAULT_SCOPE,
): Promise<PlaylistMap> {
  await fs.mkdir(scope.cacheDir, { recursive: true });
  await fs.writeFile(scope.playlistsFile, `${JSON.stringify(playlists, null, 2)}\n`);
  return playlists;
}
