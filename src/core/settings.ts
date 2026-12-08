import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { SETTINGS_FILE } from './config';

export interface Settings {
  accessToken: string;
  authEnabled: boolean;
  itunesCountry: string;
  deezerEnabled: boolean;
  musicbrainzEnabled: boolean;
  autoGenerateCatalog: boolean;
}

const DEFAULTS: Settings = {
  accessToken: '',
  authEnabled: true,
  itunesCountry: process.env.ITUNES_COUNTRY ?? 'us',
  deezerEnabled: process.env.DEEZER_ENABLED !== '0',
  musicbrainzEnabled: process.env.MUSICBRAINZ_ENABLED !== '0',
  autoGenerateCatalog: true,
};

let cache: Settings | null = null;

function readFileSafe(file: string): Partial<Settings> {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<Settings>;
  } catch {
    return {};
  }
}

function normalise(merged: Settings): Settings {
  if (!merged.accessToken) merged.accessToken = crypto.randomBytes(16).toString('hex');
  if (process.env.OTO_ACCESS_TOKEN) merged.accessToken = process.env.OTO_ACCESS_TOKEN;
  if (process.env.OTO_AUTH_ENABLED === '0') merged.authEnabled = false;
  return merged;
}

export function loadSettings(): Settings {
  if (cache) return cache;
  const merged = normalise({ ...DEFAULTS, ...readFileSafe(SETTINGS_FILE) });
  cache = merged;
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, `${JSON.stringify(merged, null, 2)}\n`, { mode: 0o600 });
  } catch {
    /* read-only volume: keep in-memory settings */
  }
  return merged;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = normalise({ ...loadSettings(), ...patch });
  cache = next;
  try {
    fs.writeFileSync(SETTINGS_FILE, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  } catch {
    /* ignore */
  }
  return next;
}

export function publicSettings(): Omit<Settings, 'accessToken'> & { hasAccessToken: boolean } {
  const { accessToken, ...rest } = loadSettings();
  return { ...rest, hasAccessToken: Boolean(accessToken) };
}

export function getAccessToken(): string {
  return loadSettings().accessToken;
}

export function isAuthEnabled(): boolean {
  return loadSettings().authEnabled;
}
