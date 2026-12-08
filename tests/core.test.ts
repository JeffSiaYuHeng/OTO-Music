import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { sanitizeFilename, normalizeForMatch, cleanYoutubeTitle, splitArtistTitle } from '../src/core/text';
import { assertInside, safeJoin } from '../src/core/path-guard';
import { findDuplicates } from '../src/library/duplicates';
import { parseProgressLine } from '../src/download/ytdlp';
import type { SongDetail } from '../src/core/types';

test('sanitizeFilename strips illegal characters but keeps unicode', () => {
  assert.equal(sanitizeFilename('a<b>c:d/e\\f|g?h*i'), 'abcdefghi');
  assert.equal(sanitizeFilename('  周杰倫 - 晴天  '), '周杰倫 - 晴天');
  assert.equal(sanitizeFilename('...'), 'untitled');
  assert.equal(sanitizeFilename(''), 'untitled');
});

test('sanitizeFilename truncates overly long names', () => {
  const out = sanitizeFilename('x'.repeat(500));
  assert.ok(out.length <= 180, `expected <= 180, got ${out.length}`);
});

test('normalizeForMatch is case and punctuation insensitive', () => {
  assert.equal(normalizeForMatch('Beyoncé — Halo!'), normalizeForMatch('beyonce halo'));
  assert.equal(normalizeForMatch("Guns N' Roses"), 'guns n roses');
});

test('cleanYoutubeTitle removes noise tags', () => {
  assert.equal(cleanYoutubeTitle('Halo (Official Video)'), 'Halo');
  assert.equal(cleanYoutubeTitle('Halo [Lyrics]'), 'Halo');
  assert.equal(cleanYoutubeTitle('晴天'), '晴天');
});

test('splitArtistTitle splits on " - " only', () => {
  assert.deepEqual(splitArtistTitle('Air Supply - Lost In Love'), {
    artist: 'Air Supply',
    title: 'Lost In Love',
  });
  assert.deepEqual(splitArtistTitle('Instrumental'), { artist: '', title: 'Instrumental' });
});

test('safeJoin blocks path traversal', () => {
  const base = '/tmp/library';
  assert.equal(safeJoin(base, 'song.mp3'), path.join(base, 'song.mp3'));
  assert.throws(() => safeJoin(base, '../escape.mp3'), /escapes allowed directory/);
  assert.throws(() => safeJoin(base, '/etc/passwd'), /escapes allowed directory/);
  // The prefix-bypass case that startsWith gets wrong:
  assert.throws(() => safeJoin(base, '../library-evil/x.mp3'), /escapes allowed directory/);
});

test('assertInside accepts the base itself and its children', () => {
  assert.doesNotThrow(() => assertInside('/tmp/library', '/tmp/library'));
  assert.doesNotThrow(() => assertInside('/tmp/library', '/tmp/library/sub/x.mp3'));
});

function song(partial: Partial<SongDetail>): SongDetail {
  return {
    id: 'x',
    filename: 'x.mp3',
    title: '',
    artist: '',
    album: '',
    duration: 0,
    coverUrl: '',
    src: '',
    addedAt: 0,
    sizeBytes: 0,
    hasCover: false,
    ...partial,
  };
}

test('findDuplicates detects exact and containment matches', () => {
  const library = [
    song({ id: '1', filename: 'Beyond - 海闊天空.mp3', title: '海闊天空', artist: 'Beyond' }),
    song({ id: '2', filename: 'Air Supply - Lost In Love.mp3', title: 'Lost In Love', artist: 'Air Supply' }),
  ];

  const exact = findDuplicates(['Beyond - 海闊天空'], library);
  assert.equal(Object.keys(exact).length, 1);
  assert.equal(exact['Beyond - 海闊天空'][0].reason, 'exact');

  const loose = findDuplicates(['lost in love'], library);
  assert.equal(Object.keys(loose).length, 1);

  const none = findDuplicates(['Completely Different Track'], library);
  assert.deepEqual(none, {});
});

test('text-query seeding ignores the YouTube channel name', () => {
  // Mirrors the pipeline's seed selection: a text search trusts the query,
  // a direct URL trusts the uploader.
  function seeds(query: string, uploader: string, rawTitle: string, inputType: string) {
    const fromQuery = splitArtistTitle(query);
    const fromDownloader = splitArtistTitle(cleanYoutubeTitle(rawTitle));
    const isDirectUrl = inputType === 'youtube';
    return {
      artist: isDirectUrl ? uploader || fromDownloader.artist : fromQuery.artist || fromDownloader.artist,
      title: isDirectUrl ? fromDownloader.title : fromQuery.title || fromDownloader.title,
    };
  }

  // Real regression: channel "mtvprogress2012" leaked into the artist tag.
  const text = seeds('Beyond - 光輝歲月', 'mtvprogress2012', 'Beyond 光輝歲月 (Official Video)', 'text');
  assert.equal(text.artist, 'Beyond');
  assert.equal(text.title, '光輝歲月');

  const url = seeds('https://youtube.com/watch?v=x', 'SomeChannel', 'SomeChannel - Live Version', 'youtube');
  assert.equal(url.artist, 'SomeChannel');
});

test('parseProgressLine extracts percent, speed and ETA', () => {
  assert.deepEqual(parseProgressLine('[download]  42.5% of 3.75MiB at 1.20MiB/s ETA 00:02'), {
    percent: 42.5,
    speed: '1.20MiB/s',
    eta: '00:02',
    message: '[download]  42.5% of 3.75MiB at 1.20MiB/s ETA 00:02',
  });
  assert.equal(parseProgressLine('[youtube] Extracting URL')?.percent, undefined);
  // JSON metadata must never surface as a UI message.
  assert.equal(parseProgressLine('{"id":"abc","title":"x"}'), null);
  assert.equal(parseProgressLine('   '), null);
});
