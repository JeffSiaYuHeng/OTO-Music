import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { enqueueDownload, listTasks } from '@/src/download/jobs';
import { findDuplicates } from '@/src/library/duplicates';
import { scanLibrary } from '@/src/library/catalog';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST { query: string, force?: boolean }
 * Creates a download task. Unless `force` is set, returns duplicate matches and
 * creates nothing when the track already exists.
 */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    force?: boolean;
    /** Expected length in seconds, from a playlist export. Enables the check
     *  that catches a search returning a different recording. */
    duration?: number;
  };
  const query = (body.query ?? '').trim();
  if (!query) return jsonError('query is required', 400);

  if (!body.force) {
    const library = await scanLibrary();
    const duplicates = findDuplicates([query], library);
    if (Object.keys(duplicates).length > 0) return jsonOk({ duplicates, task: null });
  }

  return jsonOk({ duplicates: {}, task: enqueueDownload(query, body.duration) });
});

export const GET = withAuth(async () => jsonOk(listTasks()));
