import { readCatalog } from '@/src/library/catalog';
import { readPlaylists } from '@/src/library/playlists';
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
  const [catalog, playlists] = await Promise.all([readCatalog(), readPlaylists()]);

  return (
    <MusicApp
      initialSongs={catalog.songs}
      playlists={playlists}
      binaries={binaryReport()}
      generatedAt={catalog.generatedAt}
      authRequired={isAuthEnabled()}
      initialKey={typeof key === 'string' ? key : ''}
    />
  );
}
