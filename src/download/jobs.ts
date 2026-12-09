import { newTaskId } from '../core/ids';
import { MAX_CONCURRENT_DOWNLOADS } from '../core/config';
import type { DownloadTask, TaskStatus } from '../core/types';
import { runDownloadPipeline } from './pipeline';
import { detectInputType } from './ytdlp';
import { regenerateCatalog } from '../library/catalog';

/**
 * In-memory job registry. Mirrors the legacy TASKS dict but adds a bounded
 * queue so a burst of requests cannot spawn unbounded yt-dlp processes.
 */
const tasks = new Map<string, DownloadTask>();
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

function patch(id: string, changes: Partial<DownloadTask>): void {
  const current = tasks.get(id);
  if (!current) return;
  tasks.set(id, { ...current, ...changes, updatedAt: Date.now() });
}

export function getTask(id: string): DownloadTask | undefined {
  return tasks.get(id);
}

export function listTasks(): DownloadTask[] {
  return [...tasks.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function cancelTask(id: string): boolean {
  const task = tasks.get(id);
  if (!task) return false;
  if (task.status === 'queued') {
    const idx = queue.indexOf(id);
    if (idx !== -1) queue.splice(idx, 1);
    patch(id, { status: 'cancelled', message: 'Cancelled before start' });
    return true;
  }
  return false;
}

export function clearFinished(): number {
  let removed = 0;
  for (const [id, t] of tasks) {
    if (t.status === 'done' || t.status === 'error' || t.status === 'cancelled') {
      tasks.delete(id);
      removed += 1;
    }
  }
  return removed;
}

export function enqueueDownload(query: string, expectedDuration?: number): DownloadTask {
  const inputType = detectInputType(query);
  const now = Date.now();
  const task: DownloadTask = {
    id: newTaskId(),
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
    (task as DownloadTask & { expectedDuration?: number }).expectedDuration = expectedDuration;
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

  patch(id, { status: 'downloading', message: 'Starting download…' });

  try {
    const expected = (task as DownloadTask & { expectedDuration?: number }).expectedDuration;
    const result = await runDownloadPipeline(task.query, task.inputType, (e) => {
      if (e.percent !== undefined) {
        patch(id, {
          status: 'downloading' as TaskStatus,
          // Clamp below 100: the pipeline still has tagging to do after the
          // bytes land, so only the final `done` patch may report 100.
          progress: Math.min(99, Math.round(e.percent)),
          speed: e.speed ?? tasksGet(id)?.speed ?? '',
          eta: e.eta ?? tasksGet(id)?.eta ?? '',
          message: e.message ?? tasksGet(id)?.message ?? '',
        });
      } else if (e.message) {
        patch(id, { message: e.message });
      }
    }, expected);

    const mismatch = result.verification && !result.verification.ok;
    patch(id, {
      status: 'done',
      progress: 100,
      filename: result.filename,
      // A mismatch is reported rather than hidden: the file is kept, but the
      // user needs to know it may be the wrong recording.
      message: mismatch
        ? `Saved as ${result.filename} — check: ${result.verification!.problems.join('; ')}`
        : `Saved as ${result.filename}`,
      ...(mismatch ? { error: result.verification!.problems.join('; ') } : {}),
    });

    void regenerateCatalog().catch(() => {});
  } catch (error) {
    patch(id, {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
      message: 'Download failed',
    });
  }
}

function tasksGet(id: string): DownloadTask | undefined {
  return tasks.get(id);
}

export const taskStats = { get running() { return running; }, get queued() { return queue.length; } };
