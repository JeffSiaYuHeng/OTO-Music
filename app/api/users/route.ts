import fs from 'node:fs/promises';
import path from 'node:path';
import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { AUDIO_EXTENSIONS } from '@/src/core/config';
import { deleteProfilesForUser } from '@/src/core/profile';
import {
  createUser,
  deleteUser,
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

/** GET /api/users — Admin-only: list all accounts with isolated library counts. */
export const GET = withAuth(
  async () => {
    const users = listUsersSync();
    const withCounts = await Promise.all(
      users.map(async (u) => ({
        ...toPublicUser(u),
        songCount: await countSongs(u.id),
      })),
    );
    return jsonOk({ users: withCounts });
  },
  { adminOnly: true },
);

/** POST /api/users — Admin-only: create a new isolated family member account. */
export const POST = withAuth(
  async ({ req }) => {
    const body = (await req.json().catch(() => ({}))) as {
      username?: string;
      displayName?: string;
      password?: string;
    };
    if (!body.username || !body.password) {
      return jsonError('username and password are required', 400);
    }
    const created = await createUser({
      username: body.username,
      displayName: body.displayName,
      password: body.password,
      role: 'member',
    });
    return jsonOk({ user: { ...toPublicUser(created), songCount: 0 } }, 201);
  },
  { adminOnly: true },
);

/** PATCH /api/users — Admin-only: update displayName/username or reset password for an account. */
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

/** DELETE /api/users?id=...&deleteFiles=0|1 — Admin-only: remove a member account and revoke its sessions. */
export const DELETE = withAuth(
  async ({ url }) => {
    const id = url.searchParams.get('id');
    if (!id) return jsonError('id is required', 400);
    const deleteFiles = url.searchParams.get('deleteFiles') === '1';
    await deleteProfilesForUser(id);
    const removed = await deleteUser(id, { deleteFiles });
    if (!removed) return jsonError('User not found', 404);
    return jsonOk({ removed: id, deleteFiles });
  },
  { adminOnly: true },
);
