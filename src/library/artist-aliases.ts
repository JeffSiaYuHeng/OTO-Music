import fs from 'node:fs/promises';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import { normalizeForMatch } from '../core/text';
import { registerArtistAlias } from './order';

export type AliasMap = Record<string, string[]>;

const loadedScopes = new Set<string>();

export async function loadArtistAliases(scope: UserScope = DEFAULT_SCOPE): Promise<AliasMap> {
  if (loadedScopes.has(scope.userId)) return readRaw(scope);
  loadedScopes.add(scope.userId);
  const map = await readRaw(scope);
  for (const [latin, chinese] of Object.entries(map)) {
    for (const name of chinese) registerArtistAlias(latin, name);
  }
  return map;
}

async function readRaw(scope: UserScope): Promise<AliasMap> {
  try {
    const raw = await fs.readFile(scope.aliasesFile, 'utf-8');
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

export async function recordArtistAlias(
  latin: string,
  chinese: string,
  scope: UserScope = DEFAULT_SCOPE,
): Promise<void> {
  if (normalizeForMatch(latin) === normalizeForMatch(chinese)) return;
  registerArtistAlias(latin, chinese);

  const map = await readRaw(scope);
  map[latin] = [...new Set([...(map[latin] ?? []), chinese])];
  await fs.mkdir(scope.cacheDir, { recursive: true });
  await fs.writeFile(scope.aliasesFile, `${JSON.stringify(map, null, 2)}\n`);
}
