import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { deleteTrack } from '@/src/library/edit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withAuth(async ({ req, scope }) => {
  const body = (await req.json().catch(() => ({}))) as { filename?: string };
  if (!body.filename) return jsonError('filename is required', 400);
  await deleteTrack(body.filename, scope);
  return jsonOk({ deleted: body.filename });
});
