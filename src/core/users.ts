import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CACHE_DIR, PROJECT_ROOT, SONGS_DIR } from './config';

export type UserRole = 'admin' | 'member';

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  /** Empty string only for unconfigured bootstrap admin (token-only until password is set). */
  passwordHash: string;
  createdAt: number;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  hasPassword: boolean;
  createdAt: number;
}

export interface UserScope {
  userId: string;
  songsDir: string;
  cacheDir: string;
  catalogFile: string;
  playlistsFile: string;
  orderFile: string;
  aliasesFile: string;
}

interface UsersStore {
  users: Record<string, UserAccount>;
}

const USERS_FILE = path.join(CACHE_DIR, 'users.json');
const USER_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,31}$/;

export const DEFAULT_ADMIN_ID = 'admin';

export const DEFAULT_SCOPE: UserScope = {
  userId: DEFAULT_ADMIN_ID,
  songsDir: SONGS_DIR,
  cacheDir: CACHE_DIR,
  catalogFile: path.join(CACHE_DIR, 'catalog.json'),
  playlistsFile: path.join(CACHE_DIR, 'playlists.json'),
  orderFile: path.join(CACHE_DIR, 'song-order.json'),
  aliasesFile: path.join(CACHE_DIR, 'artist-aliases.json'),
};

export function getUserScope(userId?: string | null): UserScope {
  if (!userId || userId === DEFAULT_ADMIN_ID) return DEFAULT_SCOPE;
  if (!USER_ID_RE.test(userId)) {
    throw new Error(`Invalid userId: ${userId}`);
  }
  const songsDir = path.join(PROJECT_ROOT, 'data', 'users', userId, 'songs');
  const cacheDir = path.join(CACHE_DIR, 'users', userId);
  return {
    userId,
    songsDir,
    cacheDir,
    catalogFile: path.join(cacheDir, 'catalog.json'),
    playlistsFile: path.join(cacheDir, 'playlists.json'),
    orderFile: path.join(cacheDir, 'song-order.json'),
    aliasesFile: path.join(cacheDir, 'artist-aliases.json'),
  };
}

export async function ensureUserScopeDirs(scope: UserScope): Promise<void> {
  await Promise.all([
    fsp.mkdir(scope.songsDir, { recursive: true }),
    fsp.mkdir(scope.cacheDir, { recursive: true }),
  ]);
}

export function toPublicUser(user: UserAccount): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    hasPassword: Boolean(user.passwordHash),
    createdAt: user.createdAt,
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hex] = parts;
  try {
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(hex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

let cachedStore: UsersStore | null = null;
let cachedMtimeMs = -1;

function writeStoreSync(store: UsersStore): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(USERS_FILE, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 });
  cachedStore = store;
  try {
    cachedMtimeMs = fs.statSync(USERS_FILE).mtimeMs;
  } catch {
    cachedMtimeMs = Date.now();
  }
}

function readStoreSync(): UsersStore {
  try {
    const stat = fs.statSync(USERS_FILE);
    if (cachedStore && stat.mtimeMs === cachedMtimeMs) return cachedStore;
    const raw = fs.readFileSync(USERS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && 'users' in parsed) {
      const store = parsed as UsersStore;
      if (!store.users[DEFAULT_ADMIN_ID]) {
        store.users[DEFAULT_ADMIN_ID] = {
          id: DEFAULT_ADMIN_ID,
          username: 'admin',
          displayName: 'Admin',
          role: 'admin',
          passwordHash: '',
          createdAt: Date.now(),
        };
        writeStoreSync(store);
      }
      cachedStore = store;
      cachedMtimeMs = stat.mtimeMs;
      return store;
    }
  } catch {
    /* first run */
  }

  const initial: UsersStore = {
    users: {
      [DEFAULT_ADMIN_ID]: {
        id: DEFAULT_ADMIN_ID,
        username: 'admin',
        displayName: 'Admin',
        role: 'admin',
        passwordHash: '',
        createdAt: Date.now(),
      },
    },
  };
  try {
    writeStoreSync(initial);
  } catch {
    cachedStore = initial;
  }
  return initial;
}

export function getAdminUserSync(): UserAccount {
  const store = readStoreSync();
  return store.users[DEFAULT_ADMIN_ID];
}

export function getUserByIdSync(id: string): UserAccount | null {
  const store = readStoreSync();
  return store.users[id] ?? null;
}

export function getUserByUsernameSync(username: string): UserAccount | null {
  const norm = username.trim().toLowerCase();
  if (!norm) return null;
  const store = readStoreSync();
  for (const user of Object.values(store.users)) {
    if (user.username.toLowerCase() === norm) return user;
  }
  return null;
}

export function listUsersSync(): UserAccount[] {
  const store = readStoreSync();
  return Object.values(store.users).sort((a, b) => {
    if (a.role === 'admin' && b.role !== 'admin') return -1;
    if (b.role === 'admin' && a.role !== 'admin') return 1;
    return a.createdAt - b.createdAt;
  });
}

export function authenticateUser(username: string, password: string): UserAccount | null {
  const user = getUserByUsernameSync(username);
  if (!user || !user.passwordHash) return null;
  return verifyPassword(password, user.passwordHash) ? user : null;
}

function normaliseUsername(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!USERNAME_RE.test(clean)) {
    throw new Error('Username must be 2–32 chars (letters, digits, ., _, -)');
  }
  return clean;
}

function validatePassword(password: string): void {
  if (typeof password !== 'string' || password.length < 6) {
    throw new Error('Password must be at least 6 characters');
  }
  if (password.length > 128) {
    throw new Error('Password is too long');
  }
}

export async function createUser(input: {
  username: string;
  displayName?: string;
  password: string;
  role?: UserRole;
}): Promise<UserAccount> {
  const username = normaliseUsername(input.username);
  validatePassword(input.password);
  const store = readStoreSync();

  for (const existing of Object.values(store.users)) {
    if (existing.username.toLowerCase() === username) {
      throw new Error(`Username "${username}" already exists`);
    }
  }

  const slug = username.replace(/[^a-z0-9_-]/g, '-').slice(0, 16) || 'user';
  let id = slug;
  if (id === DEFAULT_ADMIN_ID || store.users[id]) {
    id = `${slug}-${crypto.randomBytes(3).toString('hex')}`;
  }

  const account: UserAccount = {
    id,
    username,
    displayName: (input.displayName || username).trim().slice(0, 40) || username,
    role: input.role === 'admin' ? 'admin' : 'member',
    passwordHash: hashPassword(input.password),
    createdAt: Date.now(),
  };

  store.users[account.id] = account;
  writeStoreSync(store);
  await ensureUserScopeDirs(getUserScope(account.id));
  return account;
}

export function updateUser(
  id: string,
  patch: { username?: string; displayName?: string; password?: string },
): UserAccount {
  const store = readStoreSync();
  const user = store.users[id];
  if (!user) throw new Error('User not found');

  if (patch.username !== undefined) {
    const nextUsername = normaliseUsername(patch.username);
    for (const existing of Object.values(store.users)) {
      if (existing.id !== id && existing.username.toLowerCase() === nextUsername) {
        throw new Error(`Username "${nextUsername}" already exists`);
      }
    }
    user.username = nextUsername;
  }

  if (patch.displayName !== undefined) {
    const clean = patch.displayName.trim().slice(0, 40);
    if (!clean) throw new Error('Display name cannot be empty');
    user.displayName = clean;
  }

  if (patch.password !== undefined) {
    validatePassword(patch.password);
    user.passwordHash = hashPassword(patch.password);
  }

  writeStoreSync(store);
  return user;
}

export async function deleteUser(id: string, options: { deleteFiles?: boolean } = {}): Promise<boolean> {
  if (id === DEFAULT_ADMIN_ID) {
    throw new Error('Cannot delete the primary admin account');
  }
  const store = readStoreSync();
  if (!store.users[id]) return false;
  delete store.users[id];
  writeStoreSync(store);

  if (options.deleteFiles) {
    const scope = getUserScope(id);
    await fsp.rm(path.dirname(scope.songsDir), { recursive: true, force: true }).catch(() => {});
    await fsp.rm(scope.cacheDir, { recursive: true, force: true }).catch(() => {});
  }
  return true;
}

export function resetUsersCacheForTests(): void {
  cachedStore = null;
  cachedMtimeMs = -1;
}

/* ---------------- Login rate limiting ---------------- */

interface RateBucket {
  failures: number;
  resetAt: number;
}

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 10;
const loginBuckets = new Map<string, RateBucket>();

export function clientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return 'local';
}

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const bucket = loginBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    if (bucket) loginBuckets.delete(ip);
    return { allowed: true };
  }
  if (bucket.failures >= RATE_MAX_FAILURES) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { allowed: true };
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const bucket = loginBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    loginBuckets.set(ip, { failures: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    bucket.failures += 1;
  }
}

export function clearLoginFailures(ip: string): void {
  loginBuckets.delete(ip);
}
