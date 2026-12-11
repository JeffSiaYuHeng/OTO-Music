import { scanLibrary } from './catalog';
import { buildOrder, writeSongOrder, type OrderEntry } from './order';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';

export interface ApplyOrderResult {
  source: string;
  total: number;
  matched: number;
  unmatched: Array<{ title: string; artist: string }>;
}

export async function writeSongsOrderFromList(
  source: string,
  entries: Array<{ title: string; artist: string; spotifyId?: string }>,
  scope: UserScope = DEFAULT_SCOPE,
): Promise<ApplyOrderResult> {
  const library = await scanLibrary(scope);

  const orderEntries: OrderEntry[] = entries.map((entry, index) => ({
    index,
    title: entry.title,
    artist: entry.artist,
    spotifyId: entry.spotifyId,
  }));

  const { order, unmatched } = buildOrder(library, orderEntries);

  await writeSongOrder(
    {
      source,
      importedAt: Date.now(),
      entries: orderEntries,
    },
    scope,
  );

  return {
    source,
    total: entries.length,
    matched: order.length,
    unmatched: unmatched.map((e) => ({ title: e.title, artist: e.artist })),
  };
}

export { readSongOrder, clearSongOrder, applyOrder } from './order';
