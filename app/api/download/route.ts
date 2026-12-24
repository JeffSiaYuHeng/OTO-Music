import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { newTaskId } from '@/src/core/ids';
import type { DownloadTask } from '@/src/core/types';
import { enqueueDownloadWithStatus, listTasks } from '@/src/download/jobs';
import { expandYouTubePlaylist, isYouTubePlaylistUrl } from '@/src/download/candidates';
import { findDuplicates } from '@/src/library/duplicates';
import { scanLibrary } from '@/src/library/catalog';
import { findSameServerMatch, reuseTrackIntoScope } from '@/src/library/reuse';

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

  // Same-server instant reuse: if another user on this host already has this exact
  // artist+title track, hard-link it into the requester's library in 0ms without yt-dlp.
  if (!body.directUrl) {
    const serverMatch = await findSameServerMatch(query, user.id, body.duration).catch(() => null);
    if (serverMatch) {
      const reused = await reuseTrackIntoScope(serverMatch, scope).catch(() => null);
      if (reused) {
        const now = Date.now();
        const instantTask: DownloadTask = {
          id: newTaskId(),
          query,
          inputType: 'text',
          status: 'done',
          method: 'server-reuse',
          message: 'Instant add from server library',
          progress: 100,
          speed: '',
          eta: '',
          filename: reused.filename,
          createdAt: now,
          updatedAt: now,
        };
        return jsonOk({ duplicates: {}, task: instantTask, alreadyQueued: false, instant: true });
      }
    }
  }

  const { task, alreadyQueued } = enqueueDownloadWithStatus(query, body.duration, user.id, {
    priority: Boolean(body.priority),
    directUrl: body.directUrl,
  });
  return jsonOk({ duplicates: {}, task, alreadyQueued });
});

export const GET = withAuth(async ({ user }) => jsonOk(listTasks(user.id)));
