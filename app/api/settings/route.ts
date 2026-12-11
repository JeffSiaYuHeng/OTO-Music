import { withAuth, jsonOk } from '@/src/core/api';
import { publicSettings, updateSettings } from '@/src/core/settings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async () => jsonOk(publicSettings()), { adminOnly: true });

export const POST = withAuth(
  async ({ req }) => {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (typeof body.authEnabled === 'boolean') patch.authEnabled = body.authEnabled;
    if (typeof body.autoGenerateCatalog === 'boolean') patch.autoGenerateCatalog = body.autoGenerateCatalog;
    return jsonOk(updateSettings(patch));
  },
  { adminOnly: true },
);
