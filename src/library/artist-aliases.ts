import fs from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR } from '../core/config';
import { normalizeForMatch } from '../core/text';
import { registerArtistAlias } from './order';

const FILE = path.join(CACHE_DIR, 'artist-aliases.json');

export type AliasMap = Record<string, string[]>;

let loaded = false;

/**
 * Persist romanised <-> Chinese artist names so the imported order keeps
 * resolving after a rename. Without this the alias table is in-memory only and
 * every restart drops half the playlist.
 */
export async function loadArtistAliases(): Promise<AliasMap> {
  if (loaded) return readRaw();
  loaded = true;
  const map = await readRaw();
  for (const [latin, chinese] of Object.entries(map)) {
    for (const name of chinese) registerArtistAlias(latin, name);
  }
  return map;
}

async function readRaw(): Promise<AliasMap> {
  try {
    const raw = await fs.readFile(FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: AliasMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === 'string');
    }
    return out;
  } catch {
    return {};
  }
}

export async function recordArtistAlias(latin: string, chinese: string): Promise<void> {
  if (normalizeForMatch(latin) === normalizeForMatch(chinese)) return;
  registerArtistAlias(latin, chinese);

  const map = await readRaw();
  map[latin] = [...new Set([...(map[latin] ?? []), chinese])];
  await fs.mkdir(CACHE_DIR, { recursive: true });
  await fs.writeFile(FILE, `${JSON.stringify(map, null, 2)}\n`);
}
