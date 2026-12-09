import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { queryVariants } from '../src/download/ytdlp';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../src/download/ytdlp.ts'),
  'utf-8',
);

/**
 * These assert argv invariants that are easy to break and expensive to notice:
 * each one, when removed, silently turns downloads into metadata-only fetches.
 */
test('--print is always paired with --no-simulate', () => {
  const printIdx = source.indexOf("'--print'");
  const noSimIdx = source.indexOf("'--no-simulate'");
  assert.ok(printIdx > -1, '--print must be present');
  assert.ok(noSimIdx > printIdx, '--no-simulate must come after --print');
});

test('progress is forced on for non-TTY children', () => {
  assert.ok(source.includes("'--progress'"), '--progress must be passed');
});

test('the metadata template is targeted rather than a full --print-json dump', () => {
  assert.ok(!source.includes("'--print-json'"), 'full JSON dump must not be used');
  assert.ok(source.includes('%(.{id,title'), 'a field template must be used');
});

test('audio is transcoded to mp3 at best quality', () => {
  assert.ok(source.includes("'--audio-format'"));
  assert.ok(source.includes("'mp3'"));
  assert.ok(source.includes("'--audio-quality'"));
});

test('queryVariants unwraps glued CJK artist names', () => {
  // Real regression: this exact query returned zero YouTube results.
  const variants = queryVariants('庸俗救星Vulgar Savior - Marry Me');
  assert.ok(variants.includes('庸俗救星Vulgar Savior - Marry Me'), 'original first');
  assert.ok(variants.includes('庸俗救星Vulgar Savior Marry Me'), 'space form');
  assert.ok(variants.includes('Marry Me'), 'title only as last resort');
  assert.equal(new Set(variants).size, variants.length, 'variants are unique');
});

test('queryVariants strips bracketed suffixes', () => {
  const variants = queryVariants('Frank Sinatra - My Way (2008 Remastered)');
  assert.ok(variants.some((v) => !v.includes('Remastered')));
  assert.ok(variants.includes('Frank Sinatra My Way'));
});

test('queryVariants leaves a plain title untouched', () => {
  assert.deepEqual(queryVariants('Hotel California'), ['Hotel California']);
});

test('looksLikeChannel spots handles but not band names', async () => {
  const { looksLikeChannel } = await import('../src/download/pipeline');

  // Real cases that produced bad filenames.
  assert.equal(looksLikeChannel('mitsumeband'), true, 'run-together handle');
  assert.equal(looksLikeChannel('Vulgar Savior'), false, 'looks like a name; provider decides');

  // Explicit markers.
  assert.equal(looksLikeChannel('Modern Sky Official'), true);
  assert.equal(looksLikeChannel('Capital Artists Official Channel'), true);
  assert.equal(looksLikeChannel('SomeArtist - Topic'), true);
  assert.equal(looksLikeChannel('ArtistVEVO'), true);
  assert.equal(looksLikeChannel('Lofi Records'), true);

  // Must not false-positive on ordinary acts — this only enables an override,
  // so a wrong yes means a possible wrong rename.
  assert.equal(looksLikeChannel('Air Supply'), false);
  assert.equal(looksLikeChannel('The Band'), false);
  assert.equal(looksLikeChannel('庸俗救星Vulgar Savior'), false);
  assert.equal(looksLikeChannel('ミツメ'), false);
  assert.equal(looksLikeChannel(''), false);
});
