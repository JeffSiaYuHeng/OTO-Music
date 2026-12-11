import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import type { UserScope } from '@/src/core/users';
import { enrichTrack, enrichAll, enrichTargets } from '@/src/library/enrich';
import { readCatalog, regenerateCatalog } from '@/src/library/catalog';
import { inferGenres } from '@/src/library/inherit';
import { updateTrack } from '@/src/library/edit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ scope }) => jsonOk({ targets: await enrichTargets(scope) }));

async function applyInferredGenres(scope: UserScope): Promise<{ candidates: number; applied: number }> {
  const catalog = await readCatalog(scope);
  const inferred = inferGenres(catalog.songs);
  let applied = 0;

  for (const item of inferred) {
    const song = catalog.songs.find((s) => s.id === item.id);
    if (!song) continue;
    try {
      await updateTrack(
        { filename: `${song.id}.mp3`, genre: item.genre },
        { skipCatalogRebuild: true },
        scope,
      );
      applied += 1;
    } catch {
      /* a single failure must not abort the sweep */
    }
  }

  if (applied > 0) await regenerateCatalog(scope);
  return { candidates: inferred.length, applied };
}

export const POST = withAuth(async ({ req, scope }) => {
  const body = (await req.json().catch(() => ({}))) as {
    filename?: string;
    apply?: boolean;
    all?: boolean;
    fillGapsOnly?: boolean;
    limit?: number;
    infer?: boolean;
    correctArtists?: boolean;
  };

  if (body.infer) return jsonOk(await applyInferredGenres(scope));

  if (body.all) {
    return jsonOk(
      await enrichAll(
        Boolean(body.apply),
        {
          fillGapsOnly: body.fillGapsOnly ?? true,
          limit: typeof body.limit === 'number' ? body.limit : undefined,
          correctArtists: body.correctArtists === true,
        },
        scope,
      ),
    );
  }

  if (!body.filename) return jsonError('filename required', 400);
  return jsonOk(
    await enrichTrack(
      body.filename,
      Boolean(body.apply),
      {
        fillGapsOnly: body.fillGapsOnly ?? true,
        correctArtists: body.correctArtists === true,
      },
      scope,
    ),
  );
});
