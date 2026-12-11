import { withAuth, jsonOk } from '@/src/core/api';
import { readCatalog, regenerateCatalog } from '@/src/library/catalog';
import { loadArtistAliases } from '@/src/library/artist-aliases';
import { applyOrder, buildOrder, readSongOrder } from '@/src/library/order';

export const dynamic = 'force-dynamic';

export const GET = withAuth(async ({ url, scope }) => {
  await loadArtistAliases(scope);
  const [catalog, savedOrder] = await Promise.all([
    url.searchParams.get('refresh') === '1' ? regenerateCatalog(scope) : readCatalog(scope),
    readSongOrder(scope),
  ]);
  const songs = savedOrder
    ? applyOrder(catalog.songs, buildOrder(catalog.songs, savedOrder.entries).order)
    : catalog.songs;
  return jsonOk({ generatedAt: catalog.generatedAt, songs });
});
