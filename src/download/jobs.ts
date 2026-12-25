import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newTaskId } from '../core/ids';
import { emitUserTasks } from '../core/events';
import { CACHE_DIR, DOWNLOAD_QUEUE_FILE, MAX_CONCURRENT_DOWNLOADS } from '../core/config';
import { DEFAULT_ADMIN_ID, getUserScope } from '../core/users';
import type { DownloadTask, TaskStatus } from '../core/types';
import { NeedsSelectionError, runDownloadPipeline } from './pipeline';
import { DownloadCancelledError, detectInputType } from './ytdlp';
import { regenerateCatalog } from '../library/catalog';

interface InternalTask extends DownloadTask {
  userId: string;
  expectedDuration?: number;
  directUrl?: string;
}

interface PersistedQueueEntry {
  id: string;
  userId: string;
  query: string;
  expectedDuration?: number;
  directUrl?: string;
  priority?: boolean;
  wasRunning?: boolean;
  createdAt: number;
}

const ACTIVE_STATUSES = new Set<TaskStatus>(['queued', 'running', 'downloading', 'tagging', 'needs_selection']);

const tasks = new Map<string, InternalTask>();
const activeControllers = new Map<string, AbortController>();
const queue: string[] = [];
let running = 0;
let maxConcurrent = MAX_CONCURRENT_DOWNLOADS;
let restored = false;
let persistChain: Promise<void> = Promise.resolve();

const MAX_KEPT = 200;

/**
 * Normalize a query or URL so identical requests deduplicate reliably
 * regardless of casing, whitespace, or YouTube/Spotify tracking params.
 */
export function normalizeQueryKey(query: string): string {
  const trimmed = query.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      for (const param of [...u.searchParams.keys()]) {
        if (/^(si|feature|utm_.*|pp|t)$/i.test(param)) {
          u.searchParams.delete(param);
        }
      }
      u.hash = '';
      return u.toString().replace(/\/$/, '').toLowerCase();
    } catch {
      return trimmed.toLowerCase();
    }
  }
  return trimmed.toLowerCase().replace(/\s+/g, ' ');
}

function toPublicTask(t: InternalTask): DownloadTask {
  const idx = t.status === 'queued' ? queue.indexOf(t.id) : -1;
  return {
    id: t.id,
    query: t.query,
    inputType: t.inputType,
    status: t.status,
    method: t.method,
    message: t.message,
    progress: t.progress,
    speed: t.speed,
    eta: t.eta,
    ...(t.filename !== undefined ? { filename: t.filename } : {}),
    ...(t.error !== undefined ? { error: t.error } : {}),
    ...(t.priority ? { priority: true } : {}),
    ...(idx >= 0 ? { queuePosition: idx + 1 } : {}),
    ...(t.candidates && t.candidates.length > 0 ? { candidates: t.candidates } : {}),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

function schedulePersist(): void {
  if (process.env.OTO_DISABLE_QUEUE_PERSIST === '1') return;

  // Snapshot active tasks in execution order: currently running first, then queued in queue order.
  const entries: PersistedQueueEntry[] = [];
  const seen = new Set<string>();

  for (const t of tasks.values()) {
    if (t.status === 'downloading' || t.status === 'running' || t.status === 'tagging') {
      seen.add(t.id);
      entries.push({
        id: t.id,
        userId: t.userId,
        query: t.query,
        expectedDuration: t.expectedDuration,
        directUrl: t.directUrl,
        priority: t.priority,
        wasRunning: true,
        createdAt: t.createdAt,
      });
    }
  }

  for (const id of queue) {
    if (seen.has(id)) continue;
    const t = tasks.get(id);
    if (!t || t.status !== 'queued') continue;
    seen.add(id);
    entries.push({
      id: t.id,
      userId: t.userId,
      query: t.query,
      expectedDuration: t.expectedDuration,
      directUrl: t.directUrl,
      priority: t.priority,
      wasRunning: false,
      createdAt: t.createdAt,
    });
  }

  const payload = JSON.stringify({ version: 1, updatedAt: Date.now(), entries }, null, 2);
  persistChain = persistChain
    .then(async () => {
      await fsp.mkdir(path.dirname(DOWNLOAD_QUEUE_FILE), { recursive: true });
      const tmp = `${DOWNLOAD_QUEUE_FILE}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, payload, 'utf8');
      await fsp.rename(tmp, DOWNLOAD_QUEUE_FILE);
    })
    .catch(() => {
      // Never crash download execution on persistence I/O errors.
    });
}

/**
 * Restore any queued or in-progress downloads saved before a server restart
 * and automatically resume pumping the queue.
 */
let stagingGcStarted = false;

async function sweepStaleStaging(maxAgeMs = 2 * 60 * 60 * 1000): Promise<void> {
  const stagingRoot = path.join(CACHE_DIR, 'staging');
  const entries = await fsp.readdir(stagingRoot).catch(() => [] as string[]);
  const cutoff = Date.now() - maxAgeMs;
  for (const name of entries) {
    const full = path.join(stagingRoot, name);
    const st = await fsp.stat(full).catch(() => null);
    if (st && st.mtimeMs < cutoff) {
      await fsp.rm(full, { recursive: true, force: true }).catch(() => {});
    }
  }
}

function startStagingGc(): void {
  if (stagingGcStarted) return;
  stagingGcStarted = true;
  void sweepStaleStaging();
  const timer = setInterval(() => { void sweepStaleStaging(); }, 6 * 60 * 60 * 1000);
  timer.unref();
}

export function restorePersistedQueue(): number {
  startStagingGc();
  if (restored) return 0;
  restored = true;
  if (process.env.OTO_DISABLE_QUEUE_PERSIST === '1') return 0;

  try {
    if (!fs.existsSync(DOWNLOAD_QUEUE_FILE)) return 0;
    const raw = fs.readFileSync(DOWNLOAD_QUEUE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { entries?: PersistedQueueEntry[] };
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    if (entries.length === 0) return 0;

    let count = 0;
    const now = Date.now();
    for (const entry of entries) {
      if (!entry?.query || typeof entry.query !== 'string') continue;
      const userId = entry.userId || DEFAULT_ADMIN_ID;
      if (findActiveTask(entry.query, userId)) continue;

      const id = entry.id || newTaskId();
      const task: InternalTask = {
        id,
        userId,
        query: entry.query,
        inputType: detectInputType(entry.query),
        status: 'queued',
        method: 'yt-dlp',
        message: entry.wasRunning ? 'Resuming after update…' : 'Queued (resumed)',
        progress: 0,
        speed: '',
        eta: '',
        priority: Boolean(entry.priority || entry.wasRunning),
        createdAt: entry.createdAt || now,
        updatedAt: now,
        ...(entry.expectedDuration && entry.expectedDuration > 0
          ? { expectedDuration: entry.expectedDuration }
          : {}),
        ...(entry.directUrl ? { directUrl: entry.directUrl } : {}),
      };
      tasks.set(id, task);
      queue.push(id);
      count += 1;
    }

    if (count > 0) {
      schedulePersist();
      void pump();
    }
    return count;
  } catch {
    return 0;
  }
}

function prune(): void {
  if (tasks.size <= MAX_KEPT) return;
  const finished = [...tasks.values()]
    .filter((t) => t.status === 'done' || t.status === 'error' || t.status === 'cancelled')
    .sort((a, b) => a.updatedAt - b.updatedAt);
  for (const t of finished.slice(0, tasks.size - MAX_KEPT)) tasks.delete(t.id);
}

const lastTaskPushByUser = new Map<string, number>();

function notifyTasks(userId: string, immediate: boolean): void {
  const now = Date.now();
  const last = lastTaskPushByUser.get(userId) ?? 0;
  if (!immediate && now - last < 350) return;
  lastTaskPushByUser.set(userId, now);
  emitUserTasks(userId, listTasks(userId));
}

function patch(id: string, changes: Partial<InternalTask>): void {
  const current = tasks.get(id);
  if (!current) return;
  tasks.set(id, { ...current, ...changes, updatedAt: Date.now() });
  notifyTasks(current.userId, Boolean(changes.status));
}

export function findActiveTask(query: string, userId: string = DEFAULT_ADMIN_ID): InternalTask | undefined {
  const key = normalizeQueryKey(query);
  for (const t of tasks.values()) {
    if (t.userId !== userId) continue;
    if (!ACTIVE_STATUSES.has(t.status)) continue;
    if (normalizeQueryKey(t.query) === key) return t;
  }
  return undefined;
}

export function getTask(id: string, userId?: string): DownloadTask | undefined {
  restorePersistedQueue();
  const task = tasks.get(id);
  if (!task) return undefined;
  if (userId && task.userId !== userId) return undefined;
  return toPublicTask(task);
}

export function listTasks(userId?: string): DownloadTask[] {
  restorePersistedQueue();
  const rank = (s: TaskStatus): number => {
    if (s === 'downloading' || s === 'running' || s === 'tagging') return 0;
    if (s === 'needs_selection') return 1;
    if (s === 'queued') return 2;
    if (s === 'error') return 3;
    return 4;
  };
  return [...tasks.values()]
    .filter((t) => (!userId ? true : t.userId === userId))
    .map(toPublicTask)
    .sort((a, b) => {
      const ra = rank(a.status);
      const rb = rank(b.status);
      if (ra !== rb) return ra - rb;
      if (a.status === 'queued' && b.status === 'queued') {
        return (a.queuePosition ?? 9999) - (b.queuePosition ?? 9999);
      }
      return b.updatedAt - a.updatedAt;
    });
}

export function cancelTask(id: string, userId?: string): boolean {
  restorePersistedQueue();
  const task = tasks.get(id);
  if (!task) return false;
  if (userId && task.userId !== userId) return false;
  if (task.status === 'queued' || task.status === 'needs_selection') {
    const idx = queue.indexOf(id);
    if (idx !== -1) queue.splice(idx, 1);
    patch(id, { status: 'cancelled', priority: false, candidates: undefined, message: 'Cancelled before start' });
    schedulePersist();
    return true;
  }
  if (task.status === 'downloading' || task.status === 'running' || task.status === 'tagging') {
    const controller = activeControllers.get(id);
    if (controller) controller.abort();
    patch(id, { status: 'cancelled', priority: false, speed: '', eta: '', message: 'Cancelled by user' });
    schedulePersist();
    return true;
  }
  return false;
}

/**
 * Move an already-queued task to the very front of the download queue
 * so it starts as soon as the next download slot opens.
 */
export function prioritizeTask(id: string, userId?: string): DownloadTask | null {
  restorePersistedQueue();
  const task = tasks.get(id);
  if (!task) return null;
  if (userId && task.userId !== userId) return null;
  if (task.status !== 'queued') return null;

  const idx = queue.indexOf(id);
  if (idx !== -1) queue.splice(idx, 1);
  queue.unshift(id);
  patch(id, { priority: true, message: 'Prioritized — next in queue' });
  schedulePersist();
  return toPublicTask(tasks.get(id)!);
}

/**
 * Resolve a `needs_selection` (or failed/cancelled) task by binding it to the
 * exact candidate URL chosen by the user and moving it to the front of the queue.
 */
export function selectTaskCandidate(
  id: string,
  candidateUrl: string,
  userId?: string,
  options?: { priority?: boolean },
): DownloadTask | null {
  restorePersistedQueue();
  const task = tasks.get(id);
  if (!task) return null;
  if (userId && task.userId !== userId) return null;
  const url = candidateUrl.trim();
  if (!/^https?:\/\//i.test(url)) return null;
  if (task.status !== 'needs_selection' && task.status !== 'error' && task.status !== 'cancelled') {
    return null;
  }

  const priority = options?.priority ?? true;
  patch(id, {
    status: 'queued',
    directUrl: url,
    candidates: undefined,
    error: undefined,
    progress: 0,
    speed: '',
    eta: '',
    priority,
    message: priority ? 'Source selected — downloading next' : 'Source selected — queued',
  });

  const existingIdx = queue.indexOf(id);
  if (existingIdx !== -1) queue.splice(existingIdx, 1);
  if (priority) queue.unshift(id);
  else queue.push(id);

  schedulePersist();
  void pump();
  return toPublicTask(tasks.get(id)!);
}

/**
 * Retry a failed or cancelled task IN PLACE so repeatedly clicking Retry
 * never spawns duplicate tasks or leaves stale failed cards behind.
 */
export function retryTask(
  id: string,
  userId?: string,
  options?: { priority?: boolean },
): { task: DownloadTask; alreadyQueued: boolean } | null {
  restorePersistedQueue();
  const task = tasks.get(id);
  if (!task) return null;
  if (userId && task.userId !== userId) return null;

  // Already active — idempotent no-op instead of duplicating
  if (ACTIVE_STATUSES.has(task.status)) {
    if (options?.priority && task.status === 'queued') {
      const bumped = prioritizeTask(id, userId);
      if (bumped) return { task: bumped, alreadyQueued: true };
    }
    return { task: toPublicTask(task), alreadyQueued: true };
  }

  if (task.status !== 'error' && task.status !== 'cancelled') return null;

  // If another active task already exists for the same query, reuse it and drop this stale copy
  const existingActive = findActiveTask(task.query, task.userId);
  if (existingActive && existingActive.id !== id) {
    tasks.delete(id);
    if (options?.priority && existingActive.status === 'queued') {
      const bumped = prioritizeTask(existingActive.id, task.userId);
      if (bumped) return { task: bumped, alreadyQueued: true };
    }
    return { task: toPublicTask(existingActive), alreadyQueued: true };
  }

  const priority = Boolean(options?.priority);
  patch(id, {
    status: 'queued',
    progress: 0,
    speed: '',
    eta: '',
    error: undefined,
    filename: undefined,
    priority,
    message: priority ? 'Prioritized — next in queue' : 'Queued',
  });

  const existingIdx = queue.indexOf(id);
  if (existingIdx !== -1) queue.splice(existingIdx, 1);
  if (priority) {
    queue.unshift(id);
  } else {
    queue.push(id);
  }
  schedulePersist();
  void pump();
  return { task: toPublicTask(tasks.get(id)!), alreadyQueued: false };
}

export function clearFinished(userId?: string): number {
  restorePersistedQueue();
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

export function enqueueDownloadWithStatus(
  query: string,
  expectedDuration?: number,
  userId: string = DEFAULT_ADMIN_ID,
  options?: { priority?: boolean; directUrl?: string },
): { task: DownloadTask; alreadyQueued: boolean } {
  restorePersistedQueue();

  // Hard backend deduplication: never create a second active task for the same query
  const existing = findActiveTask(query, userId);
  if (existing) {
    if (options?.directUrl && existing.status === 'needs_selection') {
      const selected = selectTaskCandidate(existing.id, options.directUrl, userId, {
        priority: options.priority ?? true,
      });
      if (selected) return { task: selected, alreadyQueued: false };
    }
    if (options?.priority && existing.status === 'queued') {
      const bumped = prioritizeTask(existing.id, userId);
      if (bumped) return { task: bumped, alreadyQueued: true };
    }
    return { task: toPublicTask(existing), alreadyQueued: true };
  }

  const inputType = detectInputType(query);
  const now = Date.now();
  const priority = Boolean(options?.priority);
  const task: InternalTask = {
    id: newTaskId(),
    userId,
    query,
    inputType,
    status: 'queued',
    method: 'yt-dlp',
    message: priority ? 'Prioritized — next in queue' : 'Queued',
    progress: 0,
    speed: '',
    eta: '',
    priority,
    createdAt: now,
    updatedAt: now,
    ...(options?.directUrl ? { directUrl: options.directUrl.trim() } : {}),
  };
  if (expectedDuration && expectedDuration > 0) {
    task.expectedDuration = expectedDuration;
  }
  tasks.set(task.id, task);
  if (priority) {
    queue.unshift(task.id);
  } else {
    queue.push(task.id);
  }
  prune();
  schedulePersist();
  void pump();
  return { task: toPublicTask(task), alreadyQueued: false };
}

export function enqueueDownload(
  query: string,
  expectedDuration?: number,
  userId: string = DEFAULT_ADMIN_ID,
  options?: { priority?: boolean; directUrl?: string },
): DownloadTask {
  return enqueueDownloadWithStatus(query, expectedDuration, userId, options).task;
}

async function pump(): Promise<void> {
  while (running < maxConcurrent && queue.length > 0) {
    const id = queue.shift()!;
    const task = tasks.get(id);
    if (!task || task.status !== 'queued') continue;
    running += 1;
    void execute(id).finally(() => {
      running -= 1;
      schedulePersist();
      void pump();
    });
  }
}

async function execute(id: string): Promise<void> {
  const task = tasks.get(id);
  if (!task) return;

  const scope = getUserScope(task.userId);
  const controller = new AbortController();
  activeControllers.set(id, controller);
  patch(id, { status: 'downloading', message: 'Starting download…' });
  schedulePersist();

  try {
    const result = await runDownloadPipeline(
      task.query,
      task.inputType,
      (e) => {
        if (controller.signal.aborted) return;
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
      { directUrl: task.directUrl, signal: controller.signal },
    );

    if (controller.signal.aborted) return;

    const mismatch = result.verification && !result.verification.ok;
    patch(id, {
      status: 'done',
      progress: 100,
      priority: false,
      candidates: undefined,
      filename: result.filename,
      message: mismatch
        ? `Saved as ${result.filename} — check: ${result.verification!.problems.join('; ')}`
        : `Saved as ${result.filename}`,
      ...(mismatch ? { error: result.verification!.problems.join('; ') } : {}),
    });
    schedulePersist();

    void regenerateCatalog(scope).catch(() => {});
  } catch (error) {
    if (error instanceof DownloadCancelledError || controller.signal.aborted) {
      patch(id, {
        status: 'cancelled',
        priority: false,
        speed: '',
        eta: '',
        message: 'Cancelled by user',
      });
      schedulePersist();
      return;
    }
    if (error instanceof NeedsSelectionError) {
      patch(id, {
        status: 'needs_selection',
        priority: false,
        progress: 0,
        speed: '',
        eta: '',
        error: undefined,
        candidates: error.candidates.slice(0, 8),
        message: 'Multiple sources found — tap to choose',
      });
      schedulePersist();
      return;
    }
    patch(id, {
      status: 'error',
      priority: false,
      error: error instanceof Error ? error.message : String(error),
      message: 'Download failed',
    });
    schedulePersist();
  } finally {
    activeControllers.delete(id);
  }
}

/** Test-only helper to clear in-memory state cleanly between unit tests. */
export function _resetQueueForTests(options?: { maxConcurrent?: number }): void {
  tasks.clear();
  queue.length = 0;
  running = 0;
  restored = true;
  if (options?.maxConcurrent !== undefined) {
    maxConcurrent = options.maxConcurrent;
  }
}

export const taskStats = { get running() { return running; }, get queued() { return queue.length; } };
