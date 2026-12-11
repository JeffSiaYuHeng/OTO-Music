import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { enqueueDownload, listTasks } from '@/src/download/jobs';
import { findDuplicates } from '@/src/library/duplicates';
import { scanLibrary } from '@/src/library/catalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withAuth(async ({ req, user, scope }) => {
  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    force?: boolean;
    duration?: number;
  };
  const query = (body.query ?? '').trim();
  if (!query) return jsonError('query is required', 400);

  if (!body.force) {
    const library = await scanLibrary(scope);
    const duplicates = findDuplicates([query], library);
    if (Object.keys(duplicates).length > 0) return jsonOk({ duplicates, task: null });
  }

  return jsonOk({ duplicates: {}, task: enqueueDownload(query, body.duration, user.id) });
});

export const GET = withAuth(async ({ user }) => jsonOk(listTasks(user.id)));
