import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { listProfiles, deleteProfile } from '@/src/core/profile';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Every signed-in browser, newest activity first. */
export const GET = withAuth(async () => {
  const profiles = await listProfiles();
  return jsonOk({
    profiles: profiles.map((p) => ({
      id: p.id,
      name: p.name,
      platform: p.platform,
      createdAt: p.createdAt,
      lastSeenAt: p.lastSeenAt,
    })),
  });
});

/**
 * DELETE ?id=<profile> — revoke another browser's session.
 *
 * Revoking is part of owning a credential: without it a stolen cookie could not
 * be invalidated without rotating the instance token, which signs everything
 * out at once.
 */
export const DELETE = withAuth(async ({ url }) => {
  const id = url.searchParams.get('id');
  if (!id) return jsonError('id is required', 400);
  const removed = await deleteProfile(id);
  return removed ? jsonOk({ revoked: id }) : jsonError('unknown profile', 404);
});
