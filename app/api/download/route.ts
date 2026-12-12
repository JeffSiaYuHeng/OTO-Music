import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { enqueueDownloadWithStatus, listTasks } from '@/src/download/jobs';
import { findDuplicates } from '@/src/library/duplicates';
import { scanLibrary } from '@/src/library/catalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = withAuth(async ({ req, user, scope }) => {
  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    force?: boolean;
    duration?: number;
    priority?: boolean;
    directUrl?: string;
  };
  const query = (body.query ?? '').trim();
  if (!query) return jsonError('query is required', 400);

  if (!body.force) {
    const library = await scanLibrary(scope);
    const duplicates = findDuplicates([query], library);
    if (Object.keys(duplicates).length > 0) return jsonOk({ duplicates, task: null, alreadyQueued: false });
  }

  const { task, alreadyQueued } = enqueueDownloadWithStatus(query, body.duration, user.id, {
    priority: Boolean(body.priority),
    directUrl: body.directUrl,
  });
  return jsonOk({ duplicates: {}, task, alreadyQueued });
});

export const GET = withAuth(async ({ user }) => jsonOk(listTasks(user.id)));
