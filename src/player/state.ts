/**
 * Server-side playback state.
 *
 * The audio element lives in the browser, so the server cannot play anything by
 * itself. What it *can* do is hold the authoritative "what should be playing"
 * and push commands to connected clients.
 *
 * This is a single in-memory registry, deliberately not persisted: a restart
 * means no client is playing anything anyway, and stale state would make the
 * MCP tools lie.
 */

export interface NowPlayingInput extends Omit<NowPlaying, 'updatedAt'> {}

export interface NowPlaying {
  /** Track id, i.e. the filename without extension. */
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverUrl?: string;
  /** Playback position in seconds, as last reported by the client. */
  position: number;
  playing: boolean;
  /** Volume 0..1. */
  volume: number;
  /** Wall-clock time of the last update, for staleness checks. */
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

const state: { nowPlaying: NowPlaying | null } = { nowPlaying: null };
const listeners = new Set<Listener>();
const stateListeners = new Set<StateListener>();
let seq = 0;

function broadcastState(): void {
  for (const listener of stateListeners) {
    try {
      listener(state.nowPlaying);
    } catch {
      /* one broken client must not block the others */
    }
  }
}

/** Commands issued but not yet consumed by a client. */
const pending: CommandEnvelope[] = [];
const MAX_PENDING = 20;

export function getNowPlaying(): NowPlaying | null {
  return state.nowPlaying;
}

export function setNowPlaying(next: NowPlayingInput): NowPlaying {
  state.nowPlaying = { ...next, updatedAt: Date.now() };
  broadcastState();
  return state.nowPlaying;
}

export function patchNowPlaying(patch: Partial<NowPlaying>): NowPlaying | null {
  if (!state.nowPlaying) return null;
  state.nowPlaying = { ...state.nowPlaying, ...patch, updatedAt: Date.now() };
  broadcastState();
  return state.nowPlaying;
}

export function clearNowPlaying(): void {
  state.nowPlaying = null;
  broadcastState();
}

export function getLatestSeq(): number {
  return seq;
}

export function subscribeState(listener: StateListener): () => void {
  stateListeners.add(listener);
  return () => stateListeners.delete(listener);
}

/**
 * Queue a command and deliver it to every connected client.
 *
 * Commands are kept briefly so a client connecting a moment later still
 * receives them. Without that, "play X" issued while the tab was loading would
 * be lost — which is exactly the case when someone asks an assistant to play
 * something and then opens the app.
 */
export function issue(command: Command): CommandEnvelope {
  seq += 1;
  const envelope: CommandEnvelope = { seq, command };

  pending.push(envelope);
  if (pending.length > MAX_PENDING) pending.shift();

  for (const listener of listeners) {
    try {
      listener(envelope);
    } catch {
      /* one broken client must not block the others */
    }
  }
  return envelope;
}

/** Replay commands newer than `sinceSeq`, for a client that just connected. */
export function replaySince(sinceSeq: number): CommandEnvelope[] {
  return pending.filter((e) => e.seq > sinceSeq);
}

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clientCount(): number {
  return listeners.size;
}

/** Exposed for tests. */
export function reset(): void {
  state.nowPlaying = null;
  listeners.clear();
  stateListeners.clear();
  pending.length = 0;
  seq = 0;
}
