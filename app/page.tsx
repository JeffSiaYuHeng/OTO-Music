import { readCatalog } from '@/src/library/catalog';
import { readPlaylists } from '@/src/library/playlists';
import { readSongOrder, applyOrder, buildOrder } from '@/src/library/order';
import { loadArtistAliases } from '@/src/library/artist-aliases';
import { binaryReport } from '@/src/core/binaries';
import { isAuthEnabled } from '@/src/core/settings';
import MusicApp from '@/components/MusicApp';
import ProfileGate from '@/components/ProfileGate';

export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ key?: string }>;
}) {
  const { key } = await searchParams;
  // Aliases must be registered before buildOrder runs, or renamed artists fall
  // out of the saved order.
  await loadArtistAliases();
  const [catalog, playlists] = await Promise.all([readCatalog(), readPlaylists()]);
  const savedOrder = await readSongOrder();

  // Ids are filenames, and retagging changes a filename, so the order is
  // re-resolved against the current library on every request. Matched songs
  // come first in saved order; anything new keeps its recently-added position
  // at the end.
  const songs = savedOrder
    ? applyOrder(catalog.songs, buildOrder(catalog.songs, savedOrder.entries).order)
    : catalog.songs;

  return (
    <ProfileGate initialKey={typeof key === 'string' ? key : ''}>
      <MusicApp
        initialSongs={songs}
        playlists={playlists}
        binaries={binaryReport()}
        generatedAt={catalog.generatedAt}
        authRequired={isAuthEnabled()}
        initialKey={typeof key === 'string' ? key : ''}
      />
    </ProfileGate>
  );
}
