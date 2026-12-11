import { cookies } from 'next/headers';
import { readCatalog } from '@/src/library/catalog';
import { readPlaylists } from '@/src/library/playlists';
import { readSongOrder, applyOrder, buildOrder } from '@/src/library/order';
import { loadArtistAliases } from '@/src/library/artist-aliases';
import { binaryReport } from '@/src/core/binaries';
import { isAuthEnabled } from '@/src/core/settings';
import { resolveSessionFromCookieHeader } from '@/src/core/auth';
import { getAdminUserSync, getUserScope } from '@/src/core/users';
import MusicApp from '@/components/MusicApp';
import ProfileGate from '@/components/ProfileGate';

import type { Song } from '@/src/core/types';

export const dynamic = 'force-dynamic';

const orderedSongsCache = new Map<string, Song[]>();

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ key?: string; invite?: string }>;
}) {
  const { key, invite } = await searchParams;
  const authRequired = isAuthEnabled();
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${encodeURIComponent(c.value)}`)
    .join('; ');

  const session = resolveSessionFromCookieHeader(cookieHeader, typeof key === 'string' ? key : '');
  const activeUser = session.user ?? (!authRequired ? getAdminUserSync() : null);

  // Never serialize library data into SSR HTML for unauthenticated visitors.
  if (!activeUser) {
    return (
      <ProfileGate
        initialKey={typeof key === 'string' ? key : ''}
        initialInvite={typeof invite === 'string' ? invite : ''}
        authRequired={authRequired}
        initialSignedIn={false}
      >
        <MusicApp
          initialSongs={[]}
          playlists={{}}
          binaries={{}}
          generatedAt={0}
          authRequired={authRequired}
          initialKey={typeof key === 'string' ? key : ''}
        />
      </ProfileGate>
    );
  }

  const scope = getUserScope(activeUser.id);
  await loadArtistAliases(scope);
  const [catalog, playlists, savedOrder] = await Promise.all([
    readCatalog(scope),
    readPlaylists(scope),
    readSongOrder(scope),
  ]);

  const orderCacheKey = `${activeUser.id}:${catalog.generatedAt}:${catalog.songs.length}:${savedOrder?.importedAt ?? 0}:${savedOrder?.entries.length ?? 0}`;
  let songs = orderedSongsCache.get(orderCacheKey);
  if (!songs) {
    songs = savedOrder
      ? applyOrder(catalog.songs, buildOrder(catalog.songs, savedOrder.entries).order)
      : catalog.songs;
    if (orderedSongsCache.size > 32) orderedSongsCache.clear();
    orderedSongsCache.set(orderCacheKey, songs);
  }

  return (
    <ProfileGate
      initialKey={typeof key === 'string' ? key : ''}
      initialInvite={typeof invite === 'string' ? invite : ''}
      authRequired={authRequired}
      initialSignedIn={true}
    >
      <MusicApp
        initialSongs={songs}
        playlists={playlists}
        binaries={binaryReport()}
        generatedAt={catalog.generatedAt}
        authRequired={authRequired}
        initialKey={typeof key === 'string' ? key : ''}
        userName={activeUser.displayName || activeUser.username}
      />
    </ProfileGate>
  );
}
