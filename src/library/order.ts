import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_SCOPE, type UserScope } from '../core/users';
import { normalizeForMatch } from '../core/text';
import type { Song } from '../core/types';


export interface OrderEntry {
  /** Position in the source list, 0-based. */
  index: number;
  title: string;
  artist: string;
  spotifyId?: string;
}

export interface SongOrder {
  source: string;
  importedAt: number;
  entries: OrderEntry[];
}

/**
 * Normalise a title for comparison by removing *version* information the two
 * sides disagree on, without touching words that are part of the real title.
 * "Live and Let Die" must survive intact; "I Want to Break Free - Single Remix"
 * must collapse to "I Want to Break Free".
 *
 *   1. bracketed groups are dropped ("(2005 Remaster)", "【Official】")
 *   2. a trailing " - <segment>" is dropped when that segment mentions a
 *      version keyword ("- Single Remix", "- 2020 Remaster", "- Live")
 *
 * Mid-title keywords are deliberately left alone: deleting them globally
 * destroys legitimate titles such as "Live and Let Die".
 */
const VERSION_KEYWORD =
  /\b(remaster(?:ed)?|live|demo|version|edit|mix|single|mono|stereo|acoustic|radio|extended|instrumental|explicit|slowed|reverb)\b/i;

export function stripVersionNoise(input: string): string {
  let out = input.replace(/[([【][^)\]}】]*[)\]}】]/g, ' ');

  for (let i = 0; i < 3; i += 1) {
    const match = /\s+-\s+([^-]+)$/.exec(out);
    if (!match || !VERSION_KEYWORD.test(match[1])) break;
    out = out.slice(0, match.index);
  }

  return out
    .replace(/\s+/g, ' ')
    .replace(/^[-\s]+|[-\s]+$/g, '')
    .trim();
}

/**
 * Artist variants for matching.
 *
 * Spotify lists every credited artist ("YELLOW黃宣, 9m88"); a downloaded file
 * usually carries only the first ("YELLOW黃宣"). Rather than guess, we try each
 * credit individually as well as the full string. CJK names are also tried
 * without their trailing Latin transliteration ("YELLOW黃宣" -> "YELLOW").
 */
/**
 * Romanised <-> Chinese aliases, collected from the renames themselves.
 *
 * A Spotify export names artists in Latin script ("Jay Chou") while the library
 * now stores the Chinese form ("周杰伦"). Without this, every renamed track
 * would fall out of the imported order.
 *
 * Keyed by normalised form on both sides so either direction resolves.
 */
const ARTIST_ALIASES = new Map<string, string[]>();

export function registerArtistAlias(latin: string, chinese: string): void {
  const a = normalizeForMatch(latin);
  const b = normalizeForMatch(chinese);
  if (!a || !b || a === b) return;
  ARTIST_ALIASES.set(a, [...new Set([...(ARTIST_ALIASES.get(a) ?? []), b])]);
  ARTIST_ALIASES.set(b, [...new Set([...(ARTIST_ALIASES.get(b) ?? []), a])]);
}

export function aliasesFor(artist: string): string[] {
  return ARTIST_ALIASES.get(normalizeForMatch(artist)) ?? [];
}

export function artistVariants(artist: string): string[] {
  const out = new Set<string>();
  const full = artist.trim();
  if (!full) return [];

  out.add(full);
  for (const alias of aliasesFor(full)) out.add(alias);

  // "A, B & C" and "A; B" and "A feat. B" all mean multiple credits.
  for (const part of full.split(/\s*(?:,|&|;|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)) {
    const trimmed = part.trim();
    if (trimmed) out.add(trimmed);
  }

  // "YELLOW黃宣" -> "YELLOW" and "黃宣"
  const cjkSplit = /^([\p{Script=Latin}\p{N}\s.'\-]+)([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}].*)$/u.exec(full);
  if (cjkSplit) {
    if (cjkSplit[1].trim()) out.add(cjkSplit[1].trim());
    if (cjkSplit[2].trim()) out.add(cjkSplit[2].trim());
  }

  return [...out];
}

interface IndexedSong {
  song: Song;
  key: string;
  titleKey: string;
  cleanTitleKey: string;
  artistKeys: string[];
}

/**
 * Match a source list to files on disk.
 *
 * Strategy, most specific first, and each step only accepts an unambiguous
 * result:
 *   1. exact "artist - title"
 *   2. exact title, when exactly one file has it
 *   3. title with version noise stripped
 *   4. title substring, when exactly one file matches
 *
 * Returns the order plus the ids that could not be matched, so the caller can
 * surface them rather than silently dropping songs.
 */
export function buildOrder(songs: Song[], entries: OrderEntry[]): { order: string[]; unmatched: OrderEntry[] } {
  const index: IndexedSong[] = songs.map((song) => ({
    song,
    key: normalizeForMatch(`${song.artist} - ${song.title}`),
    titleKey: normalizeForMatch(song.title),
    cleanTitleKey: normalizeForMatch(stripVersionNoise(song.title)),
    artistKeys: [...new Set([song.artist, ...artistVariants(song.artist)].map((a) => normalizeForMatch(a)))],
  }));

  // Several files can normalise to the same key ("I Want To Break Free" vs
  // "I Want to Break Free"). A Map would keep only one and make the other
  // permanently unmatchable, so keep every candidate.
  const byKey = new Map<string, IndexedSong[]>();
  for (const entry of index) {
    const list = byKey.get(entry.key) ?? [];
    list.push(entry);
    byKey.set(entry.key, list);
  }
  const byTitle = new Map<string, IndexedSong[]>();
  const byCleanTitle = new Map<string, IndexedSong[]>();

  for (const entry of index) {
    (byTitle.get(entry.titleKey) ?? byTitle.set(entry.titleKey, []).get(entry.titleKey)!).push(entry);
    (byCleanTitle.get(entry.cleanTitleKey) ?? byCleanTitle.set(entry.cleanTitleKey, []).get(entry.cleanTitleKey)!).push(entry);
  }

  const used = new Set<string>();
  const order: string[] = [];
  const unmatched: OrderEntry[] = [];

  for (const entry of entries) {
    const full = normalizeForMatch(`${entry.artist} - ${entry.title}`);
    const titleKey = normalizeForMatch(entry.title);
    const cleanTitleKey = normalizeForMatch(stripVersionNoise(entry.title));

    let hit: IndexedSong | undefined;

    const exactPool = byKey.get(full) ?? [];
    const exactFresh = exactPool.filter((e) => !used.has(e.song.id));
    if (exactFresh.length > 0) hit = exactFresh[0];
    else if (exactPool.length === 1) hit = exactPool[0];

    if (!hit) {
      const all = byTitle.get(titleKey) ?? [];
      const fresh = all.filter((e) => !used.has(e.song.id));
      // Prefer an unused file; fall back to reusing one when the source list
      // lists the same song twice.
      if (fresh.length === 1) hit = fresh[0];
      else if (fresh.length === 0 && all.length === 1) hit = all[0];
    }

    if (!hit) {
      const all = byCleanTitle.get(cleanTitleKey) ?? [];
      const fresh = all.filter((e) => !used.has(e.song.id));
      if (fresh.length === 1) hit = fresh[0];
      else if (fresh.length === 0 && all.length === 1) hit = all[0];
    }

    // Any credit from a multi-artist entry, against any artist variant of the
    // file, using the version-stripped title. This is what resolves
    // "YELLOW黃宣, 9m88 - 怪天氣" against the file "YELLOW黃宣 - 怪天氣".
    if (!hit) {
      const wantArtists = new Set(artistVariants(entry.artist).map((a) => normalizeForMatch(a)));
      const pool = index.filter(
        (e) => e.cleanTitleKey === cleanTitleKey && e.artistKeys.some((a) => wantArtists.has(a)),
      );
      const fresh = pool.filter((e) => !used.has(e.song.id));
      if (fresh.length === 1) hit = fresh[0];
      else if (fresh.length === 0 && pool.length === 1) hit = pool[0];
    }

    // Containment, but only when the artist also agrees — otherwise
    // "Bread - If" would match "Alicia Keys - If I Ain't Got You".
    if (!hit && cleanTitleKey.length >= 2) {
      const wantArtists = new Set(artistVariants(entry.artist).map((a) => normalizeForMatch(a)));
      const containedWithArtist = index.filter(
        (e) =>
          !used.has(e.song.id) &&
          e.artistKeys.some((a) => wantArtists.has(a)) &&
          (e.cleanTitleKey.includes(cleanTitleKey) || cleanTitleKey.includes(e.cleanTitleKey)),
      );
      if (containedWithArtist.length === 1) hit = containedWithArtist[0];
    }

    if (!hit && titleKey.length >= 4) {
      const contained = index.filter(
        (e) =>
          !used.has(e.song.id) &&
          (e.cleanTitleKey.includes(cleanTitleKey) || cleanTitleKey.includes(e.cleanTitleKey)),
      );
      if (contained.length === 1) hit = contained[0];
    }

    if (hit) {
      used.add(hit.song.id);
      if (!order.includes(hit.song.id)) order.push(hit.song.id);
    } else {
      unmatched.push(entry);
    }
  }

  return { order, unmatched };
}

export async function readSongOrder(scope: UserScope = DEFAULT_SCOPE): Promise<SongOrder | null> {
  try {
    const raw = await fs.readFile(scope.orderFile, 'utf-8');
    const parsed = JSON.parse(raw) as SongOrder;
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function writeSongOrder(order: SongOrder, scope: UserScope = DEFAULT_SCOPE): Promise<void> {
  await fs.mkdir(scope.cacheDir, { recursive: true });
  await fs.writeFile(scope.orderFile, `${JSON.stringify(order, null, 2)}\n`);
}

export async function clearSongOrder(scope: UserScope = DEFAULT_SCOPE): Promise<void> {
  await fs.rm(scope.orderFile, { force: true });
}

/**
 * Apply the saved order to a song list.
 *
 * Tracks that are **not** in the imported list come first, newest first: a song
 * added five minutes ago is what you want to see when you open the library, not
 * something buried 1200 rows down because a playlist from months ago decided
 * the order. Everything the list does contain follows, in list order.
 *
 * `addedAt` is the file's mtime, so "newest" means "most recently written",
 * which covers downloaded, uploaded and retagged tracks alike.
 */
export function applyOrder(songs: Song[], order: string[]): Song[] {
  const rank = new Map(order.map((id, i) => [id, i]));

  return [...songs].sort((a, b) => {
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);

    // Both in the list: follow it.
    if (ra !== undefined && rb !== undefined) return ra - rb;

    // One in the list, one not: the outsider is newer by definition of being
    // absent, so it goes first.
    if (ra !== undefined) return 1;
    if (rb !== undefined) return -1;

    // Neither: newest first.
    return b.addedAt - a.addedAt;
  });
}
