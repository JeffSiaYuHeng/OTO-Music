import { withAuth, jsonOk } from '@/src/core/api';
import { listTasks, clearFinished, taskStats } from '@/src/download/jobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ user }) =>
  jsonOk({ tasks: listTasks(user.id), running: taskStats.running, queued: taskStats.queued }),
);

export const DELETE = withAuth(async ({ user }) => jsonOk({ removed: clearFinished(user.id) }));
