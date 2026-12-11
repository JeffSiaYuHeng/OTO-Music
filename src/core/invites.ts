import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CACHE_DIR } from './config';

export type InviteKind = 'create' | 'reset';

export interface InviteRecord {
  token: string;
  kind: InviteKind;
  targetUserId?: string;
  username: string;
  displayName: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
}

interface InviteStore {
  invites: Record<string, InviteRecord>;
}

const INVITES_FILE = path.join(CACHE_DIR, 'invites.json');
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,31}$/;

function readStoreSync(): InviteStore {
  try {
    const raw = fs.readFileSync(INVITES_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && 'invites' in parsed) {
      return parsed as InviteStore;
    }
  } catch {
    /* first run */
  }
  return { invites: {} };
}

function writeStoreSync(store: InviteStore): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(INVITES_FILE, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
}

function pruneExpired(store: InviteStore): boolean {
  const now = Date.now();
  let changed = false;
  for (const [token, rec] of Object.entries(store.invites)) {
    if (rec.usedAt || rec.expiresAt <= now) {
      delete store.invites[token];
      changed = true;
    }
  }
  return changed;
}

export function listPendingInvites(): InviteRecord[] {
  const store = readStoreSync();
  if (pruneExpired(store)) writeStoreSync(store);
  return Object.values(store.invites).sort((a, b) => b.createdAt - a.createdAt);
}

export function createInvite(input: {
  kind: InviteKind;
  targetUserId?: string;
  username: string;
  displayName?: string;
  ttlMs?: number;
}): InviteRecord {
  const cleanUsername = input.username.trim().toLowerCase();
  if (!USERNAME_RE.test(cleanUsername)) {
    throw new Error('Username must be 2–32 chars (letters, digits, ., _, -)');
  }
  const displayName = (input.displayName || cleanUsername).trim().slice(0, 40) || cleanUsername;
  const now = Date.now();
  const ttl = Math.max(60_000, Math.min(input.ttlMs ?? DEFAULT_TTL_MS, 30 * 24 * 60 * 60 * 1000));

  const store = readStoreSync();
  pruneExpired(store);

  const token = crypto.randomBytes(24).toString('hex');
  const record: InviteRecord = {
    token,
    kind: input.kind,
    ...(input.targetUserId ? { targetUserId: input.targetUserId } : {}),
    username: cleanUsername,
    displayName,
    createdAt: now,
    expiresAt: now + ttl,
  };

  store.invites[token] = record;
  writeStoreSync(store);
  return record;
}

function timingSafeEquals(aStr: string, bStr: string): boolean {
  if (!aStr || !bStr) return false;
  const a = Buffer.from(aStr);
  const b = Buffer.from(bStr);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getInviteByToken(candidate: string): InviteRecord | null {
  const clean = candidate.trim();
  if (!clean || clean.length < 16) return null;
  const store = readStoreSync();
  const now = Date.now();

  let matched: InviteRecord | null = null;
  for (const [token, rec] of Object.entries(store.invites)) {
    if (timingSafeEquals(clean, token) && !rec.usedAt && rec.expiresAt > now) {
      matched = rec;
    }
  }
  return matched;
}

export function consumeInvite(candidate: string): InviteRecord | null {
  const matched = getInviteByToken(candidate);
  if (!matched) return null;
  const store = readStoreSync();
  delete store.invites[matched.token];
  writeStoreSync(store);
  return matched;
}

export function revokeInvite(token: string): boolean {
  const store = readStoreSync();
  if (!store.invites[token]) return false;
  delete store.invites[token];
  writeStoreSync(store);
  return true;
}
