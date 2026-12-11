import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { listProfiles, deleteProfile } from '@/src/core/profile';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** List only the signed-in user's own browser sessions. */
export const GET = withAuth(async ({ user }) => {
  return jsonOk({ profiles: await listProfiles(user.id) });
});

/** Revoke one of the signed-in user's own browser sessions. */
export const DELETE = withAuth(async ({ url, user }) => {
  const id = url.searchParams.get('id');
  if (!id) return jsonError('id is required', 400);
  const removed = await deleteProfile(id, user.id);
  if (!removed) return jsonError('Profile not found', 404);
  return jsonOk({ removed: id });
});
