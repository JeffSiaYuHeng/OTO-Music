import { DEFAULT_ADMIN_ID } from '../core/users';

export interface NowPlayingInput extends Omit<NowPlaying, 'updatedAt'> {}

export interface NowPlaying {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverUrl?: string;
  position: number;
  playing: boolean;
  volume: number;
  updatedAt: number;
}

export type Command =
  | { type: 'play'; id?: string }
  | { type: 'pause' }
  | { type: 'toggle' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'seek'; position: number }
  | { type: 'volume'; volume: number }
  | { type: 'stop' }
  | { type: 'transfer'; to: string; from: string | null; nowPlaying: NowPlaying | null };

export interface CommandEnvelope {
  seq: number;
  command: Command;
}

type Listener = (envelope: CommandEnvelope) => void;
type StateListener = (nowPlaying: NowPlaying | null) => void;

interface PlayerRoom {
  nowPlaying: NowPlaying | null;
  seq: number;
  pending: CommandEnvelope[];
  listeners: Set<Listener>;
  stateListeners: Set<StateListener>;
}

const MAX_PENDING = 20;
const rooms = new Map<string, PlayerRoom>();

function roomFor(userId: string = DEFAULT_ADMIN_ID): PlayerRoom {
  let room = rooms.get(userId);
  if (!room) {
    room = {
      nowPlaying: null,
      seq: 0,
      pending: [],
      listeners: new Set(),
      stateListeners: new Set(),
    };
    rooms.set(userId, room);
  }
  return room;
}

export function getNowPlaying(userId: string = DEFAULT_ADMIN_ID): NowPlaying | null {
  return roomFor(userId).nowPlaying;
}

export function getLatestSeq(userId: string = DEFAULT_ADMIN_ID): number {
  return roomFor(userId).seq;
}

function broadcastState(room: PlayerRoom): void {
  for (const listener of room.stateListeners) {
    try {
      listener(room.nowPlaying);
    } catch {
      /* ignore broken subscriber */
    }
  }
}

export function setNowPlaying(
  next: NowPlayingInput,
  userId: string = DEFAULT_ADMIN_ID,
): NowPlaying {
  const room = roomFor(userId);
  room.nowPlaying = { ...next, updatedAt: Date.now() };
  broadcastState(room);
  return room.nowPlaying;
}

export function patchNowPlaying(
  patch: Partial<NowPlaying>,
  userId: string = DEFAULT_ADMIN_ID,
): NowPlaying | null {
  const room = roomFor(userId);
  if (!room.nowPlaying) return null;
  room.nowPlaying = { ...room.nowPlaying, ...patch, updatedAt: Date.now() };
  broadcastState(room);
  return room.nowPlaying;
}

export function clearNowPlaying(userId: string = DEFAULT_ADMIN_ID): void {
  const room = roomFor(userId);
  room.nowPlaying = null;
  broadcastState(room);
}

export function subscribeState(
  listener: StateListener,
  userId: string = DEFAULT_ADMIN_ID,
): () => void {
  const room = roomFor(userId);
  room.stateListeners.add(listener);
  return () => room.stateListeners.delete(listener);
}

export function issue(command: Command, userId: string = DEFAULT_ADMIN_ID): CommandEnvelope {
  const room = roomFor(userId);
  room.seq += 1;
  const envelope: CommandEnvelope = { seq: room.seq, command };

  room.pending.push(envelope);
  if (room.pending.length > MAX_PENDING) room.pending.shift();

  for (const listener of room.listeners) {
    try {
      listener(envelope);
    } catch {
      /* one broken client must not block the others */
    }
  }
  return envelope;
}

export function replaySince(sinceSeq: number, userId: string = DEFAULT_ADMIN_ID): CommandEnvelope[] {
  return roomFor(userId).pending.filter((e) => e.seq > sinceSeq);
}

export function subscribe(listener: Listener, userId: string = DEFAULT_ADMIN_ID): () => void {
  const room = roomFor(userId);
  room.listeners.add(listener);
  return () => room.listeners.delete(listener);
}

export function clientCount(userId: string = DEFAULT_ADMIN_ID): number {
  return roomFor(userId).listeners.size;
}

/** Exposed for tests. Resets one user's room (or all rooms when userId is omitted). */
export function reset(userId?: string): void {
  if (userId) {
    rooms.delete(userId);
  } else {
    rooms.clear();
  }
}
