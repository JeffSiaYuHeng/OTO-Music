import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { getTask, cancelTask, prioritizeTask, retryTask } from '@/src/download/jobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ params, user }) => {
  const task = getTask(params.id, user.id);
  return task ? jsonOk(task) : jsonError('Task not found', 404);
});

export const PATCH = withAuth(async ({ req, params, user }) => {
  const body = (await req.json().catch(() => ({}))) as {
    action?: 'prioritize' | 'retry';
    priority?: boolean;
  };

  if (body.action === 'prioritize') {
    const updated = prioritizeTask(params.id, user.id);
    return updated ? jsonOk({ task: updated }) : jsonError('Task is not queued', 409);
  }

  if (body.action === 'retry') {
    const result = retryTask(params.id, user.id, { priority: Boolean(body.priority) });
    return result ? jsonOk(result) : jsonError('Task cannot be retried', 409);
  }

  return jsonError('Invalid action', 400);
});

export const DELETE = withAuth(async ({ params, user }) => {
  const cancelled = cancelTask(params.id, user.id);
  return cancelled ? jsonOk({ cancelled: true }) : jsonError('Task not cancellable', 409);
});
