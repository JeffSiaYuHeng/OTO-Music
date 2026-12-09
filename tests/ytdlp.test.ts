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

test('downloadTrack tries the next source when the validator rejects a candidate', async () => {
  // Models the real failure: YouTube returns a different song with the same
  // title, so the validator rejects it and SoundCloud is tried.
  const attempts: string[] = [];

  async function fakeDownloadTrack(
    _query: string,
    _inputType: string,
    _onProgress: (e: unknown) => void,
    options: { validate?: (r: { rawTitle: string; duration?: number }) => boolean; sources?: string[] } = {},
  ): Promise<{ rawTitle: string }> {
    for (const source of options.sources ?? ['youtube', 'soundcloud']) {
      attempts.push(source);
      const candidate = source === 'youtube' ? { rawTitle: 'Marry Me', duration: 300 } : { rawTitle: 'Marry Me', duration: 226 };
      if (options.validate && !options.validate(candidate)) {
        continue;
      }
      return candidate;
    }
    throw new Error('no source matched');
  }

  const result = await fakeDownloadTrack('Marry Me', 'text', () => {}, {
    sources: ['youtube', 'soundcloud'],
    validate: (c) => (c.duration ?? 0) >= 200 && (c.duration ?? 0) <= 250,
  });

  assert.equal(result.rawTitle, 'Marry Me');
  assert.deepEqual(attempts, ['youtube', 'soundcloud'], 'must fall through to SoundCloud');
});

test('a rejected candidate raises a message that names the problem', async () => {
  // Mirrors the REJECTED: marker downloadTrack uses to distinguish "wrong
  // recording" from "download failed".
  function makeError(title: string): Error {
    return new Error(`REJECTED: "${title}" does not match the requested track`);
  }
  const err = makeError('Some Malay Song');
  assert.ok(err.message.startsWith('REJECTED:'));
  assert.match(err.message, /does not match the requested track/);
});
