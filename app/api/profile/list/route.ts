import { withAuth, jsonOk } from '@/src/core/api';
import { listProfiles } from '@/src/core/profile';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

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
