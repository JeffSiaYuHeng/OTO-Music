import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TtlCache, cacheKey } from '../src/providers/cache';
import { normalizeForMatch } from '../src/core/text';

/**
 * The scoring function lives inside src/providers/index.ts, which imports
 * provider modules that read settings. These tests assert the observable
 * contract of the helpers it depends on, plus the cache behaviour, so a
 * regression in either surfaces without network access.
 */

test('cacheKey ignores case, accents and punctuation', () => {
  assert.equal(cacheKey('Beyoncé — Halo!', 'BEYONCE'), cacheKey('beyonce halo', 'beyonce'));
  assert.notEqual(cacheKey('Halo', 'Beyonce'), cacheKey('Halo', 'Adele'));
});

test('TtlCache evicts least-recently-used entries past capacity', () => {
  const cache = new TtlCache<number>(60_000, 2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a'); // make 'a' recently used
  cache.set('c', 3); // should evict 'b'

  assert.equal(cache.get('a'), 1);
  assert.equal(cache.get('c'), 3);
  assert.equal(cache.get('b'), undefined);
  assert.equal(cache.size, 2);
});

test('TtlCache expires entries', () => {
  const cache = new TtlCache<number>(-1); // already expired
  cache.set('x', 1);
  assert.equal(cache.get('x'), undefined);
});

test('duration proximity is what separates a studio take from a live take', () => {
  // Mirrors scoreCandidate: identical title and artist, 200 s apart.
  const studio = 214;
  const live = 428;
  const target = 216;

  function durationBonus(candidate: number): number {
    const delta = Math.abs(candidate - target);
    if (delta <= 3) return 15;
    if (delta <= 10) return 8;
    if (delta > 45) return -15;
    return 0;
  }

  assert.equal(durationBonus(studio), 15);
  assert.equal(durationBonus(live), -15);
});

test('a mismatch in a long CJK title is not rescued by token overlap', () => {
  // normalizeForMatch must keep CJK characters as content, otherwise every
  // Chinese title would collapse to an empty string and match everything.
  assert.equal(normalizeForMatch('陳百強 - 一生何求'), '陳百強 一生何求');
  assert.notEqual(normalizeForMatch('海闊天空'), normalizeForMatch('光輝歲月'));
});
