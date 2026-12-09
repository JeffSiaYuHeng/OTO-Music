import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CACHE_DIR } from './config';
import { loadSettings } from './settings';

/**
 * Browser profiles.
 *
 * The access token used to live only in sessionStorage, so closing the tab
 * signed the user out and every plain `fetch` (device registration, player
 * state) arrived without credentials and silently 401'd.
 *
 * A profile is a long-lived token bound to a browser, stored server-side so it
 * survives reloads, new tabs, and a page opened without `?key=`. It is a
 * credential, so it is written 0600 and never logged.
 */

export interface Profile {
  /** Stable id used in storage; also the cookie value. */
  id: string;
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

async function readStore(): Promise<ProfileStore> {
  try {
    const raw = await fs.readFile(FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && 'profiles' in parsed) {
      return parsed as ProfileStore;
    }
  } catch {
    /* first run */
  }
  return { profiles: {} };
}

async function writeStore(store: ProfileStore): Promise<void> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(FILE, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
}

export async function listProfiles(): Promise<Profile[]> {
  const store = await readStore();
  return Object.values(store.profiles).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

/** Create a profile that is already trusted with the current access token. */
export async function createProfile(input: { name?: string; platform?: string }): Promise<Profile> {
  const store = await readStore();
  const profile: Profile = {
    id: crypto.randomBytes(16).toString('hex'),
    name: (input.name || 'This device').trim().slice(0, 40),
    createdAt: Date.now(),
    lastSeenAt: Date.now(),
    platform: input.platform || 'web',
  };
  store.profiles[profile.id] = profile;
  await writeStore(store);
  return profile;
}

export async function getProfile(id: string): Promise<Profile | null> {
  const store = await readStore();
  return store.profiles[id] ?? null;
}

export async function touchProfile(id: string, patch: Partial<Profile> = {}): Promise<Profile | null> {
  const store = await readStore();
  const profile = store.profiles[id];
  if (!profile) return null;
  Object.assign(profile, patch, { lastSeenAt: Date.now() });
  await writeStore(store);
  return profile;
}

export async function deleteProfile(id: string): Promise<boolean> {
  const store = await readStore();
  if (!store.profiles[id]) return false;
  delete store.profiles[id];
  await writeStore(store);
  return true;
}

/**
 * Verify a candidate token against the active one.
 *
 * Profiles do not have their own secret: they borrow the instance access token,
 * so a token rotation invalidates every profile at once — which is the desired
 * behaviour for a single-user server.
 */
export function isTokenValid(candidate: string): boolean {
  const expected = loadSettings().accessToken;
  if (!expected) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
