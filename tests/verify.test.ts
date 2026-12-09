import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyDownload } from '../src/download/verify';

test('a correct download passes', () => {
  const r = verifyDownload(
    { title: 'Marry Me', artist: '庸俗救星Vulgar Savior', duration: 241 },
    { title: 'Marry Me', artist: '庸俗救星Vulgar Savior', duration: 226 },
  );
  assert.equal(r.ok, true, r.problems.join('; '));
});

test('the real regression: a 4-minute Malay song for a 3:46 track', () => {
  // This is what actually happened — same title, entirely different recording.
  const r = verifyDownload(
    { title: 'Marry Me', artist: 'Some Malay Artist', duration: 300 },
    { title: 'Marry Me', artist: '庸俗救星Vulgar Savior', duration: 226 },
  );
  assert.equal(r.ok, false);
  assert.ok(
    r.problems.some((p) => /duration is 300s but expected 226s/.test(p)),
    `expected a duration problem, got: ${r.problems.join('; ')}`,
  );
  assert.ok(r.warnings.some((w) => /artist/.test(w)));
});

test('a 30-second preview is rejected', () => {
  const r = verifyDownload({ title: 'Marry Me', duration: 30 }, { title: 'Marry Me' });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /too short/.test(p)));
});

test('an hour-long mix is rejected', () => {
  const r = verifyDownload({ title: 'Marry Me', duration: 3600 }, { title: 'Marry Me' });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /mix or live set/.test(p)));
});

test('a music-video title containing the real title passes', () => {
  const r = verifyDownload(
    { title: '庸俗救星 | Marry Me【Official Music Video】', duration: 241 },
    { title: 'Marry Me', artist: '庸俗救星Vulgar Savior', duration: 226 },
  );
  assert.equal(r.ok, true, r.problems.join('; '));
});

test('a completely different title fails', () => {
  const r = verifyDownload({ title: 'Ghost of Chicago', duration: 200 }, { title: 'Marry Me' });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /does not contain/.test(p)));
});

test('an artist that is a substring of the expected one is not flagged', () => {
  // "Vulgar Savior" is part of "庸俗救星Vulgar Savior", so it is the same act
  // under a shorter name — a channel handle, not a different artist.
  const r = verifyDownload(
    { title: 'Marry Me', artist: 'Vulgar Savior', duration: 241 },
    { title: 'Marry Me', artist: '庸俗救星Vulgar Savior', duration: 241 },
  );
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 0, 'containment means the same act');
});

test('a genuinely different artist is a warning, not a failure', () => {
  const r = verifyDownload(
    { title: 'Marry Me', artist: 'Some Malay Singer', duration: 241 },
    { title: 'Marry Me', artist: '庸俗救星Vulgar Savior', duration: 241 },
  );
  assert.equal(r.ok, true, 'title and duration agree, so it is not fatal');
  assert.equal(r.warnings.length, 1);
});

test('missing duration skips the length check instead of failing', () => {
  const r = verifyDownload({ title: 'Marry Me' }, { title: 'Marry Me', duration: 226 });
  assert.equal(r.ok, true);
});
