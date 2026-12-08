import { withAuth, jsonOk } from '@/src/core/api';
import { readCatalog, regenerateCatalog } from '@/src/library/catalog';

export const dynamic = 'force-dynamic';

export const GET = withAuth(async ({ url }) => {
  if (url.searchParams.get('refresh') === '1') {
    return jsonOk(await regenerateCatalog());
  }
  return jsonOk(await readCatalog());
});
