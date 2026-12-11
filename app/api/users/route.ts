import fs from 'node:fs/promises';
import path from 'node:path';
import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { AUDIO_EXTENSIONS } from '@/src/core/config';
import { createInvite, listPendingInvites, revokeInvite } from '@/src/core/invites';
import { deleteProfilesForUser, listProfiles } from '@/src/core/profile';
import {
  createUser,
  deleteUser,
  getUserByIdSync,
  getUserByUsernameSync,
  getUserScope,
  listUsersSync,
  toPublicUser,
  updateUser,
} from '@/src/core/users';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function countSongs(userId: string): Promise<number> {
  try {
    const scope = getUserScope(userId);
    const entries = await fs.readdir(scope.songsDir);
    return entries.filter((e) => AUDIO_EXTENSIONS.has(path.extname(e).toLowerCase())).length;
  } catch {
    return 0;
  }
}

/** GET /api/users — Admin-only: list accounts (with song & session counts) and pending invite links. */
export const GET = withAuth(
  async () => {
    const users = listUsersSync();
    const allProfiles = await listProfiles();
    const sessionCounts = new Map<string, number>();
    for (const p of allProfiles) {
      sessionCounts.set(p.userId, (sessionCounts.get(p.userId) ?? 0) + 1);
    }

    const withStats = await Promise.all(
      users.map(async (u) => ({
        ...toPublicUser(u),
        songCount: await countSongs(u.id),
        sessionCount: sessionCounts.get(u.id) ?? 0,
      })),
    );
    return jsonOk({ users: withStats, invites: listPendingInvites() });
  },
  { adminOnly: true },
);

/**
 * POST /api/users — Admin-only:
 * - { mode: 'invite', username, displayName? } -> one-time first-login invite URL
 * - { mode: 'reset-invite', id } -> one-time password reset URL for existing user
 * - { username, displayName?, password } -> directly create member with password
 */
export const POST = withAuth(
  async ({ req }) => {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: 'invite' | 'reset-invite' | 'direct';
      id?: string;
      username?: string;
      displayName?: string;
      password?: string;
    };

    if (body.mode === 'invite') {
      if (!body.username) return jsonError('username is required', 400);
      if (getUserByUsernameSync(body.username)) {
        return jsonError(`Username "${body.username.trim().toLowerCase()}" already exists`, 409);
      }
      const invite = createInvite({
        kind: 'create',
        username: body.username,
        displayName: body.displayName,
      });
      return jsonOk({ invite }, 201);
    }

    if (body.mode === 'reset-invite') {
      if (!body.id) return jsonError('id is required', 400);
      const target = getUserByIdSync(body.id);
      if (!target) return jsonError('User not found', 404);
      const invite = createInvite({
        kind: 'reset',
        targetUserId: target.id,
        username: target.username,
        displayName: target.displayName,
      });
      return jsonOk({ invite }, 201);
    }

    if (!body.username || !body.password) {
      return jsonError('username and password are required', 400);
    }
    const created = await createUser({
      username: body.username,
      displayName: body.displayName,
      password: body.password,
      role: 'member',
    });
    return jsonOk({ user: { ...toPublicUser(created), songCount: 0, sessionCount: 0 } }, 201);
  },
  { adminOnly: true },
);

/** PATCH /api/users — Admin-only: update displayName/username or reset password directly. */
export const PATCH = withAuth(
  async ({ req }) => {
    const body = (await req.json().catch(() => ({}))) as {
      id?: string;
      username?: string;
      displayName?: string;
      password?: string;
    };
    if (!body.id) return jsonError('id is required', 400);
    const updated = updateUser(body.id, {
      ...(body.username !== undefined ? { username: body.username } : {}),
      ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
      ...(body.password !== undefined ? { password: body.password } : {}),
    });
    if (body.password !== undefined) {
      await deleteProfilesForUser(updated.id);
    }
    return jsonOk({ user: { ...toPublicUser(updated), songCount: await countSongs(updated.id) } });
  },
  { adminOnly: true },
);

/**
 * DELETE /api/users — Admin-only:
 * - ?invite=<token> -> revoke pending invite
 * - ?id=<userId>&revokeSessionsOnly=1 -> sign out all devices for that user
 * - ?id=<userId>&deleteFiles=0|1 -> remove member account
 */
export const DELETE = withAuth(
  async ({ url }) => {
    const inviteToken = url.searchParams.get('invite');
    if (inviteToken) {
      const removed = revokeInvite(inviteToken);
      if (!removed) return jsonError('Invite not found', 404);
      return jsonOk({ revokedInvite: inviteToken });
    }

    const id = url.searchParams.get('id');
    if (!id) return jsonError('id or invite is required', 400);

    if (url.searchParams.get('revokeSessionsOnly') === '1') {
      const count = await deleteProfilesForUser(id);
      return jsonOk({ revokedSessions: count, id });
    }

    const deleteFiles = url.searchParams.get('deleteFiles') === '1';
    await deleteProfilesForUser(id);
    const removed = await deleteUser(id, { deleteFiles });
    if (!removed) return jsonError('User not found', 404);
    return jsonOk({ removed: id, deleteFiles });
  },
  { adminOnly: true },
);
