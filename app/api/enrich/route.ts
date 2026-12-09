import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { enrichTrack, enrichAll, enrichTargets } from '@/src/library/enrich';
import { readCatalog } from '@/src/library/catalog';
import { inferGenres } from '@/src/library/inherit';
import { updateTrack } from '@/src/library/edit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET -> how many tracks are missing metadata. */
export const GET = withAuth(async () => jsonOk({ targets: await enrichTargets() }));

/**
 * POST { filename?, apply?, all?, fillGapsOnly?, limit? }
 * - { filename, apply } -> one track (apply=false returns candidates only)
 * - { all: true, apply, limit? } -> sweep tracks missing genre/album/year/track
 *
 * `fillGapsOnly` defaults to true for a sweep: a bulk run must never clobber
 * tags the user already curated.
 */
/**
 * POST { infer: true }
 * Fill missing genres from album/artist evidence already in the library. This
 * touches nothing that already has a value and makes no network calls, so it is
 * safe to run at any time.
 */
async function applyInferredGenres(): Promise<{ candidates: number; applied: number }> {
  const catalog = await readCatalog();
  const inferred = inferGenres(catalog.songs);
  let applied = 0;

  for (const item of inferred) {
    const song = catalog.songs.find((s) => s.id === item.id);
    if (!song) continue;
    try {
      await updateTrack(
        { filename: `${song.id}.mp3`, genre: item.genre },
        { skipCatalogRebuild: true },
      );
      applied += 1;
    } catch {
      /* a single failure must not abort the sweep */
    }
  }

  if (applied > 0) await regenerateCatalogQuietly();
  return { candidates: inferred.length, applied };
}

async function regenerateCatalogQuietly(): Promise<void> {
  const { regenerateCatalog } = await import('@/src/library/catalog');
  await regenerateCatalog();
}

export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => ({}))) as {
    filename?: string;
    apply?: boolean;
    all?: boolean;
    fillGapsOnly?: boolean;
    limit?: number;
    infer?: boolean;
    correctArtists?: boolean;
  };

  if (body.infer) return jsonOk(await applyInferredGenres());

  if (body.all) {
    return jsonOk(
      await enrichAll(Boolean(body.apply), {
        fillGapsOnly: body.fillGapsOnly ?? true,
        limit: typeof body.limit === 'number' ? body.limit : undefined,
        correctArtists: body.correctArtists === true,
      }),
    );
  }

  if (!body.filename) return jsonError('filename required', 400);
  return jsonOk(
    await enrichTrack(body.filename, Boolean(body.apply), {
      fillGapsOnly: body.fillGapsOnly ?? true,
      correctArtists: body.correctArtists === true,
    }),
  );
});
