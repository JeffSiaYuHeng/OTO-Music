import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CACHE_DIR } from './config';
import { loadSettings } from './settings';
import { DEFAULT_ADMIN_ID } from './users';

/**
 * Browser profiles (sessions).
 *
 * Each profile is a server-side session token bound to a specific userId and
 * browser, stored 0600 on disk and verified on every request.
 */

export interface Profile {
  /** Stable id used in storage; also the HttpOnly cookie value. */
  id: string;
  /** Account owner id (defaults to 'admin' for legacy single-user profiles). */
  userId: string;
  /** User-visible label, e.g. "iPhone" or "Jeff's Mac". */
  name: string;
  createdAt: number;
  lastSeenAt: number;
  platform: string;
  /** Last device seen for this profile, for the device picker. */
  lastDeviceId?: string;
}

interface ProfileStore {
  profiles: Record<string, Profile>;
}

const FILE = path.join(CACHE_DIR, 'profiles.json');

let cachedStore: ProfileStore | null = null;
let cachedMtimeMs = -1;

function normaliseProfile(p: Partial<Profile> & { id: string }): Profile {
  return {
    id: p.id,
    userId: p.userId || DEFAULT_ADMIN_ID,
    name: p.name || 'This device',
    createdAt: p.createdAt ?? Date.now(),
    lastSeenAt: p.lastSeenAt ?? Date.now(),
    platform: p.platform || 'web',
    ...(p.lastDeviceId ? { lastDeviceId: p.lastDeviceId } : {}),
  };
}

function readStoreSync(): ProfileStore {
  try {
    const stat = fs.statSync(FILE);
    if (cachedStore && stat.mtimeMs === cachedMtimeMs) return cachedStore;
    const raw = fs.readFileSync(FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && 'profiles' in parsed) {
      const src = (parsed as ProfileStore).profiles ?? {};
      const profiles: Record<string, Profile> = {};
      for (const [id, p] of Object.entries(src)) {
        if (p && typeof p === 'object') {
          profiles[id] = normaliseProfile({ ...p, id });
        }
      }
      cachedStore = { profiles };
      cachedMtimeMs = stat.mtimeMs;
      return cachedStore;
    }
  } catch {
    /* first run */
  }
  return { profiles: {} };
}

async function readStore(): Promise<ProfileStore> {
  return readStoreSync();
}

async function writeStore(store: ProfileStore): Promise<void> {
  await fsp.mkdir(CACHE_DIR, { recursive: true });
  await fsp.writeFile(FILE, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  cachedStore = store;
  try {
    cachedMtimeMs = fs.statSync(FILE).mtimeMs;
  } catch {
    cachedMtimeMs = Date.now();
  }
}

export function getProfileSync(id: string): Profile | null {
  if (!id) return null;
  const store = readStoreSync();
  return store.profiles[id] ?? null;
}

export async function listProfiles(userId?: string): Promise<Profile[]> {
  const store = await readStore();
  return Object.values(store.profiles)
    .filter((p) => (!userId ? true : p.userId === userId))
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

/** Create a session profile bound to a specific user. */
export async function createProfile(input: {
  userId?: string;
  name?: string;
  platform?: string;
}): Promise<Profile> {
  const store = await readStore();
  const profile: Profile = {
    id: crypto.randomBytes(24).toString('hex'),
    userId: input.userId || DEFAULT_ADMIN_ID,
    name: (input.name || 'This device').trim().slice(0, 40) || 'This device',
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
    platform: input.platform || 'web',
  };
  store.profiles[profile.id] = profile;
  await writeStore(store);
  return profile;
}

export async function getProfile(id: string): Promise<Profile | null> {
  return getProfileSync(id);
}

export async function touchProfile(id: string, patch: Partial<Profile> = {}): Promise<Profile | null> {
  const store = await readStore();
  const profile = store.profiles[id];
  if (!profile) return null;
  Object.assign(profile, patch, { lastSeenAt: Date.now() });
  await writeStore(store);
  return profile;
}

export async function deleteProfile(id: string, ownerUserId?: string): Promise<boolean> {
  const store = await readStore();
  const existing = store.profiles[id];
  if (!existing) return false;
  if (ownerUserId && existing.userId !== ownerUserId) return false;
  delete store.profiles[id];
  await writeStore(store);
  return true;
}

export async function deleteProfilesForUser(userId: string, exceptProfileId?: string): Promise<number> {
  const store = await readStore();
  let removed = 0;
  for (const [id, profile] of Object.entries(store.profiles)) {
    if (profile.userId === userId && id !== exceptProfileId) {
      delete store.profiles[id];
      removed += 1;
    }
  }
  if (removed > 0) await writeStore(store);
  return removed;
}

/** Verify a candidate admin access token against .settings.json. */
export function isTokenValid(candidate: string): boolean {
  const expected = loadSettings().accessToken;
  if (!expected || !candidate) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resetProfilesCacheForTests(): void {
  cachedStore = null;
  cachedMtimeMs = -1;
}
