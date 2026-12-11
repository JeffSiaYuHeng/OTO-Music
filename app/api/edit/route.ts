import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { updateTrack } from '@/src/library/edit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withAuth(async ({ req, scope }) => {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const filename = typeof body.filename === 'string' ? body.filename : '';
  if (!filename) return jsonError('filename is required', 400);

  const result = await updateTrack(
    {
      filename,
      title: typeof body.title === 'string' ? body.title : undefined,
      artist: typeof body.artist === 'string' ? body.artist : undefined,
      album: typeof body.album === 'string' ? body.album : undefined,
      track: typeof body.track === 'number' ? body.track : undefined,
      year: typeof body.year === 'string' ? body.year : undefined,
      genre: typeof body.genre === 'string' ? body.genre : undefined,
    },
    {},
    scope,
  );
  return jsonOk(result);
});
