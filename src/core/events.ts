import type { DownloadTask } from './types';

export type UserEvent =
  | { type: 'tasks'; tasks: DownloadTask[] }
  | { type: 'library'; generatedAt: number };

type Listener = (event: UserEvent) => void;

const listenersByUser = new Map<string, Set<Listener>>();

export function subscribeUserEvents(userId: string, fn: Listener): () => void {
  let set = listenersByUser.get(userId);
  if (!set) {
    set = new Set();
    listenersByUser.set(userId, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
    if (set && set.size === 0) listenersByUser.delete(userId);
  };
}

function emit(userId: string, event: UserEvent): void {
  const set = listenersByUser.get(userId);
  if (!set || set.size === 0) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // Never let one broken subscriber block others
    }
  }
}

export function emitUserTasks(userId: string, tasks: DownloadTask[]): void {
  emit(userId, { type: 'tasks', tasks });
}

export function emitUserLibrary(userId: string, generatedAt: number): void {
  emit(userId, { type: 'library', generatedAt });
}
