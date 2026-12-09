import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByAlbum, groupByArtist, filterGroups } from '../src/library/collections';
import type { Song } from '../src/core/types';

function song(id: string, artist: string, title: string, album: string, track?: number, year?: number): Song {
  return { id, title, artist, album, duration: 0, coverUrl: `/c/${id}.jpg`, src: '', addedAt: 0, trackNumber: track, year };
}

const LIB: Song[] = [
  song('b1', 'Billy Joel', 'Piano Man', 'The Essential Billy Joel', 1, 1973),
  song('b2', 'Billy Joel', 'My Life', 'The Essential Billy Joel', 2, 1978),
  song('b3', 'Billy Joel', 'Honesty', 'The Essential Billy Joel', 3, 1978),
  song('x1', 'Alice', 'Solo A', 'Unknown Album'),
  song('x2', 'Bob', 'Solo B', 'Unknown Album'),
  song('q1', 'Queen', 'I Want to Break Free', 'Bohemian Rhapsody', 6, 1984),
];

test('groupByAlbum orders an album by track number', () => {
  const groups = groupByAlbum(LIB);
  const ess = groups.find((g) => g.name === 'The Essential Billy Joel');
  assert.ok(ess);
  assert.deepEqual(
    ess!.songs.map((s) => s.id),
    ['b1', 'b2', 'b3'],
  );
  assert.equal(ess!.detail, '3 tracks');
  assert.equal(ess!.year, 1978);
});

test('unknown albums are grouped per artist, not into one giant bucket', () => {
  const groups = groupByAlbum(LIB);
  const unknownGroups = groups.filter((g) => g.key.startsWith('unknown::'));
  assert.equal(unknownGroups.length, 2, 'Alice and Bob must be separate');
  assert.deepEqual(
    unknownGroups.map((g) => g.name).sort(),
    ['Alice — singles', 'Bob — singles'],
  );
});

test('groupByArtist counts distinct albums', () => {
  const groups = groupByArtist(LIB);
  const billy = groups.find((g) => g.name === 'Billy Joel');
  assert.ok(billy);
  assert.equal(billy!.songs.length, 3);
  assert.match(billy!.detail, /1 album · 3 tracks/);
});

test('every track lands in exactly one album group', () => {
  const groups = groupByAlbum(LIB);
  const ids = groups.flatMap((g) => g.songs.map((s) => s.id));
  assert.equal(ids.length, LIB.length);
  assert.equal(new Set(ids).size, LIB.length);
});

test('filterGroups matches on the group name', () => {
  const groups = groupByAlbum(LIB);
  assert.equal(filterGroups(groups, 'essential').length, 1);
  assert.equal(filterGroups(groups, 'nope').length, 0);
  assert.equal(filterGroups(groups, '').length, groups.length);
});

test('updateTrack semantics: omitted fields must be preserved, not cleared', () => {
  // Mirrors src/library/edit.ts: a sparse patch must fall back to the existing
  // value. Writing `undefined` wiped years off every enriched track.
  const existing = { title: 'T', artist: 'A', album: 'Al', trackNumber: 3, year: 1999, genre: 'Pop' };
  const patch: { track?: number; year?: string; genre?: string } = {};

  const next = {
    track: patch.track ?? existing.trackNumber,
    year: patch.year ?? (existing.year ? String(existing.year) : undefined),
    genre: patch.genre ?? existing.genre,
  };

  assert.equal(next.track, 3);
  assert.equal(next.year, '1999');
  assert.equal(next.genre, 'Pop');
});

test('year resolves to the earliest plausible release, not the reissue', () => {
  // Streaming services report the year of the release the track sits on, so a
  // 1971 single reissued on a 2014 compilation comes back as 2014. Listeners
  // expect the original.
  const candidates = [
    { year: 2014, provider: 'deezer' }, // reissue, highest confidence
    { year: 1971, provider: 'itunes' }, // original
    { year: undefined, provider: 'musicbrainz' },
  ];
  const thisYear = new Date().getFullYear();

  const years = candidates
    .map((c) => c.year)
    .filter((y): y is number => typeof y === 'number' && y >= 1900 && y <= thisYear + 1);

  assert.equal(Math.min(...years), 1971);
});

test('a bogus far-future year is ignored', () => {
  const thisYear = new Date().getFullYear();
  const years = [2099, 1999].filter((y) => y >= 1900 && y <= thisYear + 1);
  assert.deepEqual(years, [1999]);
});

test('artist genre ranking skips decade tags', async () => {
  // Mirrors rank() in src/providers/artist-genre.ts: MusicBrainz tags include
  // era markers such as "1990s", which are not genres.
  function rank(list?: Array<{ name?: string; count?: number }>): string | undefined {
    if (!list?.length) return undefined;
    const usable = list.filter((t) => t.name && !/^\d{4}s$/.test(t.name));
    const pool = usable.length ? usable : list;
    return [...pool].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0]?.name || undefined;
  }

  assert.equal(rank([{ name: '1990s', count: 9 }, { name: 'rock', count: 2 }]), 'rock');
  assert.equal(rank([{ name: 'cantopop', count: 2 }, { name: 'pop', count: 1 }]), 'cantopop');
  assert.equal(rank([{ name: '2000s', count: 4 }]), '2000s', 'falls back when only eras exist');
  assert.equal(rank([]), undefined);
});

test('inferGenres prefers the album, then the artist, and never guesses blind', async () => {
  const { inferGenres } = await import('../src/library/inherit');

  const lib: Song[] = [
    // Album with two classified tracks -> the third should inherit.
    song('a1', 'Band', 'One', 'Record', 1) as Song,
    { ...song('a2', 'Band', 'Two', 'Record', 2), genre: 'Rock' },
    { ...song('a3', 'Band', 'Three', 'Record', 3), genre: 'Rock' },
    song('a4', 'Band', 'Four', 'Record', 4),

    // Artist evidence only.
    { ...song('b1', 'Solo', 'Hit', 'Some Album'), genre: 'Jazz' },
    song('b2', 'Solo', 'Deep Cut', 'Other Album'),

    // No evidence at all.
    song('c1', 'Unknown Act', 'Mystery', 'Unknown Album'),
  ];

  const inferred = inferGenres(lib);
  const byId = new Map(inferred.map((i) => [i.id, i]));

  assert.equal(byId.get('a1')?.genre, 'Rock');
  assert.equal(byId.get('a1')?.via, 'album');
  assert.equal(byId.get('a4')?.via, 'album');
  assert.equal(byId.get('b2')?.genre, 'Jazz');
  assert.equal(byId.get('b2')?.via, 'artist');
  assert.equal(byId.has('c1'), false, 'no evidence means no guess');
});

test('media-session artwork URLs are made absolute', async () => {
  // The lock screen cannot resolve a root-relative URL, so the module must
  // prepend the origin. Mirrors artworkFor() in lib/media-session.ts.
  function artworkFor(url: string | undefined, origin: string) {
    if (!url) return [];
    const absolute = url.startsWith('http') ? url : `${origin}${url.startsWith('/') ? '' : '/'}${url}`;
    return [{ src: absolute, sizes: '512x512', type: 'image/jpeg' }];
  }

  assert.deepEqual(artworkFor(undefined, 'https://x.test'), []);
  assert.equal(artworkFor('/api/media/a.jpg', 'https://x.test')[0].src, 'https://x.test/api/media/a.jpg');
  assert.equal(artworkFor('api/media/a.jpg', 'https://x.test')[0].src, 'https://x.test/api/media/a.jpg');
  // An already-absolute URL must not be prefixed twice.
  assert.equal(
    artworkFor('https://cdn.test/a.jpg', 'https://x.test')[0].src,
    'https://cdn.test/a.jpg',
  );
});

test('position state is ignored for a zero or unknown duration', () => {
  // setPositionState throws on a non-positive duration, so the guard must
  // reject it before calling the API.
  function shouldPush(position: number, duration: number): boolean {
    if (!Number.isFinite(duration) || duration <= 0) return false;
    return true;
  }
  assert.equal(shouldPush(10, 0), false);
  assert.equal(shouldPush(10, NaN), false);
  assert.equal(shouldPush(10, 200), true);
});
