import { readCatalog } from '@/src/library/catalog';
import { readPlaylists } from '@/src/library/playlists';
import { readSongOrder, applyOrder, buildOrder } from '@/src/library/order';
import { binaryReport } from '@/src/core/binaries';
import { isAuthEnabled } from '@/src/core/settings';
import MusicApp from '@/components/MusicApp';

export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const { key } = await searchParams;
  const [catalog, playlists, savedOrder] = await Promise.all([
    readCatalog(),
    readPlaylists(),
    readSongOrder(),
  ]);

  // Ids are filenames, and retagging changes a filename, so the saved order is
  // re-resolved against the current library on every request. Matched songs
  // come first in saved order; anything new keeps its recently-added position.
  const songs = savedOrder
    ? applyOrder(catalog.songs, buildOrder(catalog.songs, savedOrder.entries).order)
    : catalog.songs;

  return (
    <MusicApp
      initialSongs={songs}
      playlists={playlists}
      binaries={binaryReport()}
      generatedAt={catalog.generatedAt}
      authRequired={isAuthEnabled()}
      initialKey={typeof key === 'string' ? key : ''}
    />
  );
}
