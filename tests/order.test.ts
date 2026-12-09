import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildOrder, applyOrder, stripVersionNoise, artistVariants } from '../src/library/order';
import type { Song } from '../src/core/types';

function song(id: string, artist: string, title: string, addedAt = 0): Song {
  return { id, title, artist, album: '', duration: 0, coverUrl: '', src: '', addedAt };
}

const LIB: Song[] = [
  song('Air Supply - Lost In Love', 'Air Supply', 'Lost In Love', 5),
  song('Eurythmics - Sweet Dreams (Are Made of This)', 'Eurythmics', 'Sweet Dreams (Are Made of This)', 4),
  song('Queen - I Want to Break Free', 'Queen', 'I Want to Break Free', 3),
  song('Makoto Matsushita - Love Was Really Gone (2018 Remaster)', 'Makoto Matsushita', 'Love Was Really Gone (2018 Remaster)', 2),
  song('Beyond - 海闊天空', 'Beyond', '海闊天空', 1),
];

test('stripVersionNoise removes bracketed and trailing version tags', () => {
  assert.equal(stripVersionNoise('Sweet Dreams (2005 Remaster)'), 'Sweet Dreams');
  assert.equal(stripVersionNoise('I Want to Break Free - Single Remix'), 'I Want to Break Free');
  assert.equal(stripVersionNoise('Love Was Really Gone'), 'Love Was Really Gone');
  // A genuine title word must survive.
  assert.equal(stripVersionNoise('Live and Let Die'), 'Live and Let Die');
});

test('exact artist-title matches resolve first', () => {
  const { order, unmatched } = buildOrder(LIB, [
    { index: 0, title: 'Lost In Love', artist: 'Air Supply' },
  ]);
  assert.deepEqual(order, ['Air Supply - Lost In Love']);
  assert.equal(unmatched.length, 0);
});

test('a remaster suffix still matches the plain file', () => {
  const { order, unmatched } = buildOrder(LIB, [
    { index: 0, title: 'Sweet Dreams (Are Made of This) - 2005 Remaster', artist: 'Eurythmics' },
    { index: 1, title: 'I Want to Break Free - Single Remix', artist: 'Queen' },
  ]);
  assert.equal(order.length, 2);
  assert.equal(unmatched.length, 0);
});

test('both sides carrying a different remaster year still match', () => {
  const { order } = buildOrder(LIB, [
    { index: 0, title: 'LOVE WAS REALLY GONE - 2020 Remaster', artist: 'Makoto Matsushita' },
  ]);
  assert.deepEqual(order, ['Makoto Matsushita - Love Was Really Gone (2018 Remaster)']);
});

test('CJK titles match exactly', () => {
  const { order } = buildOrder(LIB, [{ index: 0, title: '海闊天空', artist: 'Beyond' }]);
  assert.deepEqual(order, ['Beyond - 海闊天空']);
});

test('an ambiguous title is left unmatched rather than guessed', () => {
  const dupes: Song[] = [
    song('A - Same', 'A', 'Same'),
    song('B - Same', 'B', 'Same'),
  ];
  const { order, unmatched } = buildOrder(dupes, [{ index: 0, title: 'Same', artist: 'Unknown' }]);
  assert.equal(order.length, 0);
  assert.equal(unmatched.length, 1);
});

test('applyOrder puts newly added songs first, then the imported list', () => {
  // A track added after the playlist was imported should be at the top, not
  // buried under 1200 rows the playlist already decided the order of.
  const ordered = applyOrder(LIB, ['Queen - I Want to Break Free', 'Air Supply - Lost In Love']);
  assert.deepEqual(
    ordered.map((s) => s.id),
    [
      // not in the list, newest first
      'Eurythmics - Sweet Dreams (Are Made of This)',
      'Makoto Matsushita - Love Was Really Gone (2018 Remaster)',
      'Beyond - 海闊天空',
      // then the list, in its own order
      'Queen - I Want to Break Free',
      'Air Supply - Lost In Love',
    ],
  );
});

test('a song absent from the list always sorts above one in it', () => {
  const lib = [
    song('old-in-list', 'A', 'One', 100),
    song('brand-new', 'B', 'Two', 9999),
  ];
  const ordered = applyOrder(lib, ['old-in-list']);
  assert.deepEqual(ordered.map((s) => s.id), ['brand-new', 'old-in-list']);
});

test('artistVariants splits multiple credits and CJK transliterations', () => {
  assert.ok(artistVariants('YELLOW黃宣, 9m88').includes('YELLOW黃宣'));
  assert.ok(artistVariants('YELLOW黃宣, 9m88').includes('9m88'));
  assert.ok(artistVariants('Whyte, TENDRE').includes('TENDRE'));
  assert.ok(artistVariants('YELLOW黃宣').includes('YELLOW'));
  assert.ok(artistVariants('YELLOW黃宣').includes('黃宣'));
  assert.deepEqual(artistVariants('Air Supply'), ['Air Supply']);
});

test('a multi-artist entry matches a file carrying only the first credit', () => {
  const lib: Song[] = [
    song('YELLOW黃宣 - 怪天氣', 'YELLOW黃宣', '怪天氣'),
    song('Whyte - Let Me Be Me', 'Whyte', 'Let Me Be Me'),
  ];
  const { order, unmatched } = buildOrder(lib, [
    { index: 0, title: '怪天氣', artist: 'YELLOW黃宣, 9m88' },
    { index: 1, title: 'Let Me Be Me', artist: 'Whyte, TENDRE' },
  ]);
  assert.equal(order.length, 2);
  assert.equal(unmatched.length, 0);
});

test('containment requires the artist to agree', () => {
  const lib: Song[] = [
    song('Alicia Keys - If I Ain\'t Got You', 'Alicia Keys', "If I Ain't Got You"),
    song('Bee Gees - If I Can\'t Have You', 'Bee Gees', "If I Can't Have You"),
  ];
  const { order, unmatched } = buildOrder(lib, [{ index: 0, title: 'If', artist: 'Bread' }]);
  assert.equal(order.length, 0, 'must not guess between two unrelated "If" titles');
  assert.equal(unmatched.length, 1);
});
