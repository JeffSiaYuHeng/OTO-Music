import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { readSongOrder, writeSongsOrderFromList, clearSongOrder } from '@/src/library/order-api';
import { loadArtistAliases } from '@/src/library/artist-aliases';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET -> the saved order, or null when the library is in default order. */
export const GET = withAuth(async () => jsonOk(await readSongOrder()));

/**
 * POST { source?: string, entries: [{ title, artist, spotifyId? }] }
 * Matches the list against the library and persists the resulting order.
 */
export const POST = withAuth(async ({ req }) => {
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

  // Matching needs the romanised -> Chinese alias table, or every renamed
  // artist looks absent from the library.
  await loadArtistAliases();
  const result = await writeSongsOrderFromList(body.source ?? 'imported', entries);
  return jsonOk(result);
});

/** DELETE -> restore the default (recently-added) ordering. */
export const DELETE = withAuth(async () => {
  await clearSongOrder();
  return jsonOk({ cleared: true });
});
