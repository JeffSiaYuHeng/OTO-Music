import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { getTask, cancelTask } from '@/src/download/jobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ params }) => {
  const task = getTask(params.id);
  return task ? jsonOk(task) : jsonError('Task not found', 404);
});

export const DELETE = withAuth(async ({ params }) => {
  const cancelled = cancelTask(params.id);
  return cancelled ? jsonOk({ cancelled: true }) : jsonError('Task not cancellable', 409);
});
