import { withAuth, jsonOk } from '@/src/core/api';
import { regenerateCatalog } from '@/src/library/catalog';

export const dynamic = 'force-dynamic';

export const POST = withAuth(async ({ scope }) => jsonOk(await regenerateCatalog(scope)));
