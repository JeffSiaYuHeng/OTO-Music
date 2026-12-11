import { useSyncExternalStore } from 'react';

export interface PlaybackClock {
  progress: number;
  duration: number;
  volume: number;
}

let snapshot: PlaybackClock = { progress: 0, duration: 0, volume: 0.85 };
const listeners = new Set<() => void>();

export function setPlaybackClock(next: PlaybackClock): void {
  if (
    snapshot.progress === next.progress &&
    snapshot.duration === next.duration &&
    snapshot.volume === next.volume
  ) {
    return;
  }
  snapshot = next;
  for (const fn of listeners) fn();
}

export function getPlaybackClock(): PlaybackClock {
  return snapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlaybackClock(): PlaybackClock {
  return useSyncExternalStore(subscribe, getPlaybackClock, getPlaybackClock);
}
