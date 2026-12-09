import { scanLibrary } from './catalog';
import { buildOrder, writeSongOrder, type OrderEntry } from './order';

export interface ApplyOrderResult {
  source: string;
  total: number;
  matched: number;
  unmatched: Array<{ title: string; artist: string }>;
}

/**
 * Resolve a source list against the on-disk library, persist the resulting
 * order, and report exactly which entries could not be matched.
 */
export async function writeSongsOrderFromList(
  source: string,
  entries: Array<{ title: string; artist: string; spotifyId?: string }>,
): Promise<ApplyOrderResult> {
  const library = await scanLibrary();

  const orderEntries: OrderEntry[] = entries.map((entry, index) => ({
    index,
    title: entry.title,
    artist: entry.artist,
    spotifyId: entry.spotifyId,
  }));

  const { order, unmatched } = buildOrder(library, orderEntries);

  await writeSongOrder({
    source,
    importedAt: Date.now(),
    entries: orderEntries,
  });

  return {
    source,
    total: entries.length,
    matched: order.length,
    unmatched: unmatched.map((e) => ({ title: e.title, artist: e.artist })),
  };
}

export { readSongOrder, clearSongOrder, applyOrder } from './order';
