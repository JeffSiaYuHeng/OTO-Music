import path from 'node:path';

/**
 * Resolve `candidate` against `base` and assert it stays inside `base`.
 * Uses path.relative (not startsWith) so `/data/songs-evil` cannot pass as
 * `/data/songs`.
 */
export function safeJoin(base: string, candidate: string): string {
  const baseResolved = path.resolve(base);
  const target = path.resolve(baseResolved, candidate);
  return assertInside(baseResolved, target);
}

export function assertInside(base: string, target: string): string {
  const rel = path.relative(path.resolve(base), path.resolve(target));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    if (rel === '') return path.resolve(target);
    throw new Error(`Path escapes allowed directory: ${target}`);
  }
  return path.resolve(target);
}

export function isInside(base: string, target: string): boolean {
  try {
    assertInside(base, target);
    return true;
  } catch {
    return false;
  }
}
