import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { enqueueDownloadWithStatus, listTasks } from '@/src/download/jobs';
import { expandYouTubePlaylist, isYouTubePlaylistUrl } from '@/src/download/candidates';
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

  // Expand YouTube playlist URLs into individual queued tracks (up to 50)
  if (!body.directUrl && isYouTubePlaylistUrl(query)) {
    const entries = await expandYouTubePlaylist(query, 50);
    if (entries.length === 0) {
      return jsonError('Could not read tracks from this YouTube playlist', 400);
    }
    const library = body.force ? [] : await scanLibrary(scope);
    const ordered = body.priority ? [...entries].reverse() : entries;
    const queuedTasks = [];
    let skipped = 0;

    for (const entry of ordered) {
      if (!body.force && entry.title && Object.keys(findDuplicates([entry.title], library)).length > 0) {
        skipped += 1;
        continue;
      }
      const res = enqueueDownloadWithStatus(entry.title || entry.url, entry.duration, user.id, {
        priority: Boolean(body.priority),
        directUrl: entry.url,
      });
      if (res.alreadyQueued) {
        skipped += 1;
      } else {
        queuedTasks.push(res.task);
      }
    }

    return jsonOk({
      duplicates: {},
      task: queuedTasks[0] ?? null,
      batchCount: queuedTasks.length,
      skippedCount: skipped,
      alreadyQueued: queuedTasks.length === 0 && skipped > 0,
    });
  }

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
