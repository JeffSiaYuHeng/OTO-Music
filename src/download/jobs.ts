import { newTaskId } from '../core/ids';
import { MAX_CONCURRENT_DOWNLOADS } from '../core/config';
import { DEFAULT_ADMIN_ID, getUserScope } from '../core/users';
import type { DownloadTask, TaskStatus } from '../core/types';
import { runDownloadPipeline } from './pipeline';
import { detectInputType } from './ytdlp';
import { regenerateCatalog } from '../library/catalog';

interface InternalTask extends DownloadTask {
  userId: string;
  expectedDuration?: number;
}

const tasks = new Map<string, InternalTask>();
const queue: string[] = [];
let running = 0;

const MAX_KEPT = 200;

function prune(): void {
  if (tasks.size <= MAX_KEPT) return;
  const finished = [...tasks.values()]
    .filter((t) => t.status === 'done' || t.status === 'error' || t.status === 'cancelled')
    .sort((a, b) => a.updatedAt - b.updatedAt);
  for (const t of finished.slice(0, tasks.size - MAX_KEPT)) tasks.delete(t.id);
}

function patch(id: string, changes: Partial<InternalTask>): void {
  const current = tasks.get(id);
  if (!current) return;
  tasks.set(id, { ...current, ...changes, updatedAt: Date.now() });
}

export function getTask(id: string, userId?: string): DownloadTask | undefined {
  const task = tasks.get(id);
  if (!task) return undefined;
  if (userId && task.userId !== userId) return undefined;
  return task;
}

export function listTasks(userId?: string): DownloadTask[] {
  return [...tasks.values()]
    .filter((t) => (!userId ? true : t.userId === userId))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function cancelTask(id: string, userId?: string): boolean {
  const task = tasks.get(id);
  if (!task) return false;
  if (userId && task.userId !== userId) return false;
  if (task.status === 'queued') {
    const idx = queue.indexOf(id);
    if (idx !== -1) queue.splice(idx, 1);
    patch(id, { status: 'cancelled', message: 'Cancelled before start' });
    return true;
  }
  return false;
}

export function clearFinished(userId?: string): number {
  let removed = 0;
  for (const [id, t] of tasks) {
    if (userId && t.userId !== userId) continue;
    if (t.status === 'done' || t.status === 'error' || t.status === 'cancelled') {
      tasks.delete(id);
      removed += 1;
    }
  }
  return removed;
}

export function enqueueDownload(
  query: string,
  expectedDuration?: number,
  userId: string = DEFAULT_ADMIN_ID,
): DownloadTask {
  const inputType = detectInputType(query);
  const now = Date.now();
  const task: InternalTask = {
    id: newTaskId(),
    userId,
    query,
    inputType,
    status: 'queued',
    method: 'yt-dlp',
    message: 'Queued',
    progress: 0,
    speed: '',
    eta: '',
    createdAt: now,
    updatedAt: now,
  };
  if (expectedDuration && expectedDuration > 0) {
    task.expectedDuration = expectedDuration;
  }
  tasks.set(task.id, task);
  queue.push(task.id);
  prune();
  void pump();
  return task;
}

async function pump(): Promise<void> {
  while (running < MAX_CONCURRENT_DOWNLOADS && queue.length > 0) {
    const id = queue.shift()!;
    const task = tasks.get(id);
    if (!task || task.status !== 'queued') continue;
    running += 1;
    void execute(id).finally(() => {
      running -= 1;
      void pump();
    });
  }
}

async function execute(id: string): Promise<void> {
  const task = tasks.get(id);
  if (!task) return;

  const scope = getUserScope(task.userId);
  patch(id, { status: 'downloading', message: 'Starting download…' });

  try {
    const result = await runDownloadPipeline(
      task.query,
      task.inputType,
      (e) => {
        if (e.percent !== undefined) {
          patch(id, {
            status: 'downloading' as TaskStatus,
            progress: Math.min(99, Math.round(e.percent)),
            speed: e.speed ?? tasks.get(id)?.speed ?? '',
            eta: e.eta ?? tasks.get(id)?.eta ?? '',
            message: e.message ?? tasks.get(id)?.message ?? '',
          });
        } else if (e.message) {
          patch(id, { message: e.message });
        }
      },
      task.expectedDuration,
      scope,
    );

    const mismatch = result.verification && !result.verification.ok;
    patch(id, {
      status: 'done',
      progress: 100,
      filename: result.filename,
      message: mismatch
        ? `Saved as ${result.filename} — check: ${result.verification!.problems.join('; ')}`
        : `Saved as ${result.filename}`,
      ...(mismatch ? { error: result.verification!.problems.join('; ') } : {}),
    });

    void regenerateCatalog(scope).catch(() => {});
  } catch (error) {
    patch(id, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
      message: 'Download failed',
    });
  }
}

export const taskStats = { get running() { return running; }, get queued() { return queue.length; } };
