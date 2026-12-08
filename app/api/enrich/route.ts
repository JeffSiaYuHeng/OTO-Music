import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { enrichTrack, enrichAll } from '@/src/library/enrich';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST { filename?, apply?, all? }
 * - { filename, apply } -> enrich one track (apply=false returns candidates only)
 * - { all: true, apply } -> enrich every track missing album/cover
 */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => ({}))) as {
    filename?: string;
    apply?: boolean;
    all?: boolean;
  };
  if (body.all) return jsonOk(await enrichAll(Boolean(body.apply)));
  if (!body.filename) return jsonError('filename required', 400);
  return jsonOk(await enrichTrack(body.filename, Boolean(body.apply)));
});
