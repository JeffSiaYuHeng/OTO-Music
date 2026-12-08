import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { readPlaylists, writePlaylists, type PlaylistMap } from '@/src/library/playlists';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async () => jsonOk(await readPlaylists()));

/** Replace the whole playlist map: { "Playlist": ["song-id", ...] } */
export const PUT = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => null)) as PlaylistMap | null;
  if (!body || typeof body !== 'object') return jsonError('expected a playlist map', 400);

  const clean: PlaylistMap = {};
  for (const [name, ids] of Object.entries(body)) {
    if (!Array.isArray(ids)) continue;
    const trimmed = name.trim();
    if (trimmed) clean[trimmed] = ids.filter((id): id is string => typeof id === 'string');
  }
  await writePlaylists(clean);
  return jsonOk(clean);
});
