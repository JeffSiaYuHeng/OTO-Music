import { withAuth, jsonOk } from '@/src/core/api';
import { listTasks, clearFinished, taskStats } from '@/src/download/jobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async () =>
  jsonOk({ tasks: listTasks(), running: taskStats.running, queued: taskStats.queued }),
);

export const DELETE = withAuth(async () => jsonOk({ removed: clearFinished() }));
