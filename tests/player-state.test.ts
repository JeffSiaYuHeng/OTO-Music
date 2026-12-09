import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  issue,
  replaySince,
  subscribe,
  setNowPlaying,
  patchNowPlaying,
  getNowPlaying,
  clearNowPlaying,
  clientCount,
  reset,
} from '../src/player/state';
import {
  upsertDevice,
  removeDevice,
  getActiveDeviceId,
  isActivePlayer,
  setActiveDevice,
  listDevices,
  resetDevices,
} from '../src/player/devices';

test('a command reaches every subscriber', () => {
  reset();
  const a: number[] = [];
  const b: number[] = [];
  subscribe((e) => a.push(e.seq));
  subscribe((e) => b.push(e.seq));

  issue({ type: 'pause' });
  issue({ type: 'next' });

  assert.deepEqual(a, [1, 2]);
  assert.deepEqual(b, [1, 2]);
  reset();
});

test('a subscriber that throws does not block the others', () => {
  reset();
  const received: string[] = [];
  subscribe(() => {
    throw new Error('boom');
  });
  subscribe((e) => received.push(e.command.type));

  issue({ type: 'toggle' });
  assert.deepEqual(received, ['toggle']);
  reset();
});

test('a late client replays commands it missed', () => {
  reset();
  issue({ type: 'play', id: 'song-a' });
  issue({ type: 'pause' });

  // A client that already saw seq 1 should only get the pause.
  const missed = replaySince(1);
  assert.equal(missed.length, 1);
  assert.equal(missed[0].command.type, 'pause');

  assert.equal(replaySince(0).length, 2);
  assert.equal(replaySince(99).length, 0);
  reset();
});

test('unsubscribe stops delivery and updates the client count', () => {
  reset();
  let hits = 0;
  const off = subscribe(() => {
    hits += 1;
  });
  assert.equal(clientCount(), 1);

  issue({ type: 'pause' });
  assert.equal(hits, 1);

  off();
  assert.equal(clientCount(), 0);
  issue({ type: 'play' });
  assert.equal(hits, 1, 'no delivery after unsubscribe');
  reset();
});

test('now-playing state can be set and patched', () => {
  reset();
  setNowPlaying({
    id: 'a',
    title: 'Marry Me',
    artist: '庸俗救星Vulgar Savior',
    album: '末日倒數的庸俗週記',
    duration: 241,
    position: 0,
    playing: true,
    volume: 0.85,
  });
  assert.equal(getNowPlaying()?.title, 'Marry Me');

  patchNowPlaying({ position: 30, playing: false });
  assert.equal(getNowPlaying()?.position, 30);
  assert.equal(getNowPlaying()?.playing, false);
  assert.equal(getNowPlaying()?.title, 'Marry Me', 'untouched fields survive');

  clearNowPlaying();
  assert.equal(getNowPlaying(), null);
  reset();
});

test('patching with nothing playing is a no-op, not a crash', () => {
  reset();
  assert.equal(patchNowPlaying({ playing: true }), null);
  reset();
});

test('the first device becomes the player; later ones are remotes', () => {
  resetDevices();

  upsertDevice({ id: 'laptop', name: 'MacBook', platform: 'macos' });
  assert.equal(getActiveDeviceId(), 'laptop');
  assert.equal(isActivePlayer('laptop'), true);

  upsertDevice({ id: 'phone', name: 'iPhone', platform: 'ios' });
  assert.equal(isActivePlayer('phone'), false, 'second device must not play');
  assert.equal(listDevices()[0].id, 'laptop', 'active device sorts first');

  resetDevices();
});

test('transferring playback moves the audio to another device', () => {
  resetDevices();

  upsertDevice({ id: 'laptop', name: 'MacBook', platform: 'macos' });
  upsertDevice({ id: 'phone', name: 'iPhone', platform: 'ios' });

  setActiveDevice('phone');
  assert.equal(isActivePlayer('phone'), true);
  assert.equal(isActivePlayer('laptop'), false);

  resetDevices();
});

test('removing the active device hands control to a live one', () => {
  resetDevices();

  upsertDevice({ id: 'a', name: 'A', platform: 'web' });
  upsertDevice({ id: 'b', name: 'B', platform: 'web' });
  removeDevice('a');
  assert.equal(getActiveDeviceId(), 'b', 'playback must not be orphaned');

  resetDevices();
});
