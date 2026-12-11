import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  DEFAULT_SCOPE,
  getUserScope,
  hashPassword,
  recordLoginFailure,
  verifyPassword,
} from '../src/core/users';
import { checkAuth, isValidToken, requiresAuth } from '../src/core/auth';
import { consumeInvite, createInvite, getInviteByToken, revokeInvite } from '../src/core/invites';
import {
  getNowPlaying,
  issue,
  replaySince,
  reset as resetPlayer,
  setNowPlaying,
} from '../src/player/state';
import {
  getActiveDeviceId,
  listDevices,
  resetDevices,
  upsertDevice,
} from '../src/player/devices';

test('scrypt password hashing verifies matching password and rejects wrong password', () => {
  const hash = hashPassword('super-secret-123');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(verifyPassword('super-secret-123', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);
  assert.equal(verifyPassword('', hash), false);
});

test('forged oto_profile cookie is rejected (regression for profile: bypass)', () => {
  assert.equal(isValidToken('profile:forged-id-12345'), false);
  const req = new Request('https://oto.onotape.one/api/songs', {
    headers: { cookie: 'oto_profile=forged-id-12345' },
  });
  const result = checkAuth(req, new URL(req.url));
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
});

test('GET library and media endpoints require auth when authEnabled', () => {
  assert.equal(requiresAuth('GET', '/api/songs'), true);
  assert.equal(requiresAuth('GET', '/api/media/test.mp3'), true);
  assert.equal(requiresAuth('GET', '/api/playlists'), true);
  assert.equal(requiresAuth('GET', '/api/player/events'), true);
  assert.equal(requiresAuth('GET', '/api/profile'), false);
  assert.equal(requiresAuth('GET', '/api/health'), false);
});

test('user scopes isolate songsDir and cacheDir and reject traversal userIds', () => {
  const adminScope = getUserScope('admin');
  const sisterScope = getUserScope('sister');
  assert.equal(adminScope.songsDir, DEFAULT_SCOPE.songsDir);
  assert.notEqual(adminScope.songsDir, sisterScope.songsDir);
  assert.notEqual(adminScope.cacheDir, sisterScope.cacheDir);
  assert.ok(sisterScope.songsDir.endsWith(path.join('data', 'users', 'sister', 'songs')));
  assert.ok(sisterScope.cacheDir.endsWith(path.join('.cache', 'users', 'sister')));
  assert.throws(() => getUserScope('../escape'), /Invalid userId/);
  assert.throws(() => getUserScope('foo/bar'), /Invalid userId/);
});

test('login rate limit blocks after 10 failures and clears on success', () => {
  const ip = '203.0.113.99';
  clearLoginFailures(ip);
  for (let i = 0; i < 10; i += 1) {
    assert.equal(checkLoginRateLimit(ip).allowed, true);
    recordLoginFailure(ip);
  }
  const blocked = checkLoginRateLimit(ip);
  assert.equal(blocked.allowed, false);
  assert.ok((blocked.retryAfterSec ?? 0) > 0);
  clearLoginFailures(ip);
  assert.equal(checkLoginRateLimit(ip).allowed, true);
});

test('player state and devices are strictly isolated per userId', () => {
  resetPlayer();
  resetDevices();

  setNowPlaying(
    {
      id: 'admin-song',
      title: 'Admin Track',
      artist: 'A',
      album: 'B',
      duration: 200,
      position: 10,
      playing: true,
      volume: 0.8,
    },
    'admin',
  );
  setNowPlaying(
    {
      id: 'sister-song',
      title: 'Sister Track',
      artist: 'C',
      album: 'D',
      duration: 180,
      position: 30,
      playing: false,
      volume: 0.5,
    },
    'sister',
  );

  assert.equal(getNowPlaying('admin')?.id, 'admin-song');
  assert.equal(getNowPlaying('sister')?.id, 'sister-song');

  issue({ type: 'pause' }, 'admin');
  assert.equal(replaySince(0, 'admin').length, 1);
  assert.equal(replaySince(0, 'sister').length, 0);

  upsertDevice({ id: 'dev-admin', name: 'Jeff Phone', platform: 'ios' }, 'admin');
  upsertDevice({ id: 'dev-sister', name: 'Sister Phone', platform: 'ios' }, 'sister');
  assert.deepEqual(
    listDevices('admin').map((d) => d.id),
    ['dev-admin'],
  );
  assert.deepEqual(
    listDevices('sister').map((d) => d.id),
    ['dev-sister'],
  );
  assert.equal(getActiveDeviceId('admin'), 'dev-admin');
  assert.equal(getActiveDeviceId('sister'), 'dev-sister');

  resetPlayer();
  resetDevices();
});

test('one-time invite tokens work once, then burn, and can be revoked', () => {
  const inv = createInvite({ kind: 'create', username: 'unit_invite_user', displayName: 'Unit Invitee' });
  assert.ok(inv.token.length >= 32);
  assert.equal(getInviteByToken(inv.token)?.username, 'unit_invite_user');
  assert.equal(getInviteByToken('invalid-token-0000000000000000'), null);

  const consumed = consumeInvite(inv.token);
  assert.equal(consumed?.username, 'unit_invite_user');
  // Re-using the burned token must fail
  assert.equal(getInviteByToken(inv.token), null);
  assert.equal(consumeInvite(inv.token), null);

  const inv2 = createInvite({ kind: 'create', username: 'unit_revoke_user', displayName: 'Revoke Me' });
  assert.equal(revokeInvite(inv2.token), true);
  assert.equal(getInviteByToken(inv2.token), null);
});
