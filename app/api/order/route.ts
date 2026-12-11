import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { readSongOrder, writeSongsOrderFromList, clearSongOrder } from '@/src/library/order-api';
import { loadArtistAliases } from '@/src/library/artist-aliases';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ scope }) => jsonOk(await readSongOrder(scope)));

export const POST = withAuth(async ({ req, scope }) => {
  const body = (await req.json().catch(() => null)) as {
    source?: string;
    entries?: Array<{ title?: string; artist?: string; spotifyId?: string }>;
  } | null;

  if (!body || !Array.isArray(body.entries)) {
    return jsonError('entries array is required', 400);
  }

  const entries = body.entries
    .filter((e) => typeof e.title === 'string' && e.title.trim())
    .map((e) => ({
      title: String(e.title).trim(),
      artist: String(e.artist ?? '').trim(),
      spotifyId: typeof e.spotifyId === 'string' ? e.spotifyId : undefined,
    }));

  if (entries.length === 0) return jsonError('no usable entries', 400);

  await loadArtistAliases(scope);
  const result = await writeSongsOrderFromList(body.source ?? 'imported', entries, scope);
  return jsonOk(result);
});

export const DELETE = withAuth(async ({ scope }) => {
  await clearSongOrder(scope);
  return jsonOk({ cleared: true });
});
