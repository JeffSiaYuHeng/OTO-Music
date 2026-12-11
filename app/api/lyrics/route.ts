import { NextResponse } from "next/server";
import { checkAuth } from "@/src/core/auth";
import { getUserScope } from "@/src/core/users";
import { safeJoin } from "@/src/core/path-guard";
import { artistVariants, stripVersionNoise } from "@/src/library/order";
import fs from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface LyricLine {
  time: number;
  text: string;
}

interface LyricsPayload {
  synced: boolean;
  lines: LyricLine[];
  plain: string;
  source: "local" | "lrclib" | "netease" | "none";
  cachedAt?: number;
}

const CACHE_DIR = path.join(process.cwd(), ".cache", "lyrics");
const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000; // Retry misses after 10 minutes instead of caching forever

function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const matches = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (matches.length === 0) continue;
    const text = raw.replace(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g, "").trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const frac = m[3] ? Number(m[3].padEnd(3, "0")) / 1000 : 0;
      lines.push({ time: min * 60 + sec + frac, text });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

function toPlainLines(plain: string): LyricLine[] {
  return plain
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((text, idx) => ({ time: idx * 4, text }));
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, "");
}

function cleanTitleForSearch(raw: string): string {
  let out = stripVersionNoise(raw);
  // Strip trailing "feat. X" / "ft. X"
  out = out.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, "").trim();
  // Strip any remaining full-width or ASCII brackets like （重制版） / (Live)
  out = out.replace(/[（(【\[][^）)】\]]*[）)】\]]/g, " ").replace(/\s+/g, " ").trim();
  return out || raw.trim();
}

function buildArtistCandidates(rawArtist: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (v: string) => {
    const t = v.trim();
    if (!t || t.toLowerCase() === "unknown artist") return;
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };

  push(rawArtist);
  // Split collaborations on &, /, ,, 、, ×, feat., ft.
  for (const part of rawArtist.split(/\s*(?:&|,|\/|、|×|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)) {
    push(part);
  }
  for (const v of artistVariants(rawArtist)) {
    push(v);
  }
  // If an artist name mixes Latin + CJK (e.g. "Cheer Chen 陳綺貞" or "?te 壞特"), also try CJK-only & Latin-only halves
  const cjkOnly = rawArtist.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g)?.join(" ");
  if (cjkOnly) push(cjkOnly);
  const latinOnly = rawArtist.match(/[A-Za-z][A-Za-z0-9' .-]{1,}/g)?.join(" ").trim();
  if (latinOnly && latinOnly.length >= 2) push(latinOnly);

  return out.slice(0, 6);
}

function isDistinctiveTitle(title: string): boolean {
  const n = norm(title);
  const hasCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(n);
  return hasCjk ? n.length >= 2 : n.length >= 4;
}

function titleMatches(candidateTitle: string, targetTitle: string): boolean {
  const a = norm(cleanTitleForSearch(candidateTitle));
  const b = norm(cleanTitleForSearch(targetTitle));
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

function artistMatchesAny(candidateArtist: string, artistCandidates: string[]): boolean {
  const cand = norm(candidateArtist);
  if (!cand) return false;
  for (const a of artistCandidates) {
    const na = norm(a);
    if (na.length >= 2 && (cand.includes(na) || na.includes(cand))) return true;
  }
  return false;
}

async function readLocalLrc(userId: string | undefined, songId: string): Promise<LyricsPayload | null> {
  if (!userId || !songId) return null;
  try {
    const scope = getUserScope(userId);
    const lrcPath = safeJoin(scope.songsDir, `${songId}.lrc`);
    const raw = await fs.readFile(lrcPath, "utf-8");
    const lines = parseLrc(raw);
    if (lines.length > 0) {
      return { synced: true, lines, plain: raw, source: "local" };
    }
    const plainLines = toPlainLines(raw);
    if (plainLines.length > 0) {
      return { synced: false, lines: plainLines, plain: raw, source: "local" };
    }
  } catch {
    // no local .lrc sidecar
  }
  return null;
}

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  syncedLyrics?: string;
  plainLyrics?: string;
  duration?: number;
  instrumental?: boolean;
}

function pickBestLrclib(
  list: LrclibRecord[],
  cleanTitle: string,
  artistCandidates: string[],
  duration: number,
  requireArtistOrCloseDuration: boolean,
): LyricsPayload | null {
  if (!Array.isArray(list) || list.length === 0) return null;

  const scored: Array<{ item: LrclibRecord; score: number }> = [];
  for (const item of list) {
    if (!item.syncedLyrics && !item.plainLyrics) continue;
    const tMatch = item.trackName ? titleMatches(item.trackName, cleanTitle) : false;
    const aMatch = item.artistName ? artistMatchesAny(item.artistName, artistCandidates) : false;
    const durDiff = duration > 0 && item.duration ? Math.abs(item.duration - duration) : null;

    if (requireArtistOrCloseDuration) {
      if (!tMatch) continue;
      if (!aMatch && (durDiff === null || durDiff > 18)) continue;
    }

    let score = 0;
    if (item.syncedLyrics) score += 40;
    if (tMatch) score += 30;
    if (aMatch) score += 35;
    if (durDiff !== null) {
      if (durDiff <= 3) score += 30;
      else if (durDiff <= 8) score += 18;
      else if (durDiff <= 18) score += 8;
      else score -= 20;
    }
    scored.push({ item, score });
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0].item;

  if (best.syncedLyrics) {
    const lines = parseLrc(best.syncedLyrics);
    if (lines.length > 0) {
      return { synced: true, lines, plain: best.plainLyrics || "", source: "lrclib" };
    }
  }
  if (best.plainLyrics) {
    const lines = toPlainLines(best.plainLyrics);
    if (lines.length > 0) {
      return { synced: false, lines, plain: best.plainLyrics, source: "lrclib" };
    }
  }
  return null;
}

async function fetchFromLrclib(
  rawTitle: string,
  cleanTitle: string,
  artistCandidates: string[],
  album: string,
  duration: number,
): Promise<LyricsPayload | null> {
  const headers = { "User-Agent": "OTO-Music/2.0 (https://github.com/oto-music)" };

  // 1. Exact get with primary artist
  const primaryArtist = artistCandidates[0] ?? "";
  if (primaryArtist) {
    try {
      const params = new URLSearchParams({ track_name: cleanTitle, artist_name: primaryArtist });
      if (album && album !== "Unknown Album") params.set("album_name", album);
      if (duration > 0) params.set("duration", String(Math.round(duration)));
      const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        headers,
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const data = (await res.json()) as LrclibRecord;
        const picked = pickBestLrclib([data], cleanTitle, artistCandidates, duration, false);
        if (picked) return picked;
      }
    } catch {
      // fall through to search
    }
  }

  // 2. Fuzzy search across cleaned title + artist variants (up to 3 variants)
  const queries: string[] = [];
  for (const artist of artistCandidates.slice(0, 3)) {
    queries.push(`${cleanTitle} ${artist}`.trim());
  }
  if (rawTitle !== cleanTitle && primaryArtist) {
    queries.push(`${rawTitle} ${primaryArtist}`.trim());
  }

  for (const q of queries) {
    try {
      const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
        headers,
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const list = (await res.json()) as LrclibRecord[];
      const picked = pickBestLrclib(list, cleanTitle, artistCandidates, duration, false);
      if (picked) return picked;
    } catch {
      // try next variant
    }
  }

  // 3. Title-only track_name fallback (strictly verified by artist or close duration)
  if (isDistinctiveTitle(cleanTitle)) {
    try {
      const res = await fetch(
        `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanTitle)}`,
        { headers, signal: AbortSignal.timeout(4500) },
      );
      if (res.ok) {
        const list = (await res.json()) as LrclibRecord[];
        const picked = pickBestLrclib(list, cleanTitle, artistCandidates, duration, true);
        if (picked) return picked;
      }
    } catch {
      // ignore
    }
  }

  return null;
}

interface NeteaseSong {
  id: number;
  name?: string;
  dt?: number; // milliseconds
  ar?: Array<{ name?: string }>;
}

async function fetchNeteaseLyricById(songId: number): Promise<LyricsPayload | null> {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    Referer: "https://music.163.com/",
  };
  const lRes = await fetch(`https://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`, {
    headers,
    signal: AbortSignal.timeout(4500),
  });
  if (!lRes.ok) return null;
  const lJson = (await lRes.json()) as { lrc?: { lyric?: string }; klyric?: { lyric?: string } };
  const rawLrc = lJson.lrc?.lyric || "";
  if (!rawLrc) return null;
  const lines = parseLrc(rawLrc);
  if (lines.length > 0) {
    return { synced: true, lines, plain: rawLrc, source: "netease" };
  }
  const plainLines = toPlainLines(rawLrc);
  if (plainLines.length > 0) {
    return { synced: false, lines: plainLines, plain: rawLrc, source: "netease" };
  }
  return null;
}

async function fetchFromNetease(
  cleanTitle: string,
  artistCandidates: string[],
  duration: number,
): Promise<LyricsPayload | null> {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    Referer: "https://music.163.com/",
  };

  const queries: Array<{ q: string; strict: boolean }> = [];
  for (const a of artistCandidates.slice(0, 2)) {
    queries.push({ q: `${cleanTitle} ${a}`.trim(), strict: false });
  }
  if (isDistinctiveTitle(cleanTitle)) {
    queries.push({ q: cleanTitle, strict: true });
  }

  for (const { q, strict } of queries) {
    try {
      const sRes = await fetch(
        `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(q)}&type=1&limit=6`,
        { headers, signal: AbortSignal.timeout(4500) },
      );
      if (!sRes.ok) continue;
      const sJson = (await sRes.json()) as { result?: { songs?: NeteaseSong[] } };
      const songs = sJson.result?.songs;
      if (!Array.isArray(songs) || songs.length === 0) continue;

      const ranked: Array<{ id: number; score: number }> = [];
      for (const s of songs) {
        const tMatch = s.name ? titleMatches(s.name, cleanTitle) : false;
        const artistsJoined = (s.ar ?? []).map((x) => x.name ?? "").join(" ");
        const aMatch = artistMatchesAny(artistsJoined, artistCandidates);
        const durSec = s.dt ? s.dt / 1000 : 0;
        const durDiff = duration > 0 && durSec > 0 ? Math.abs(durSec - duration) : null;

        if (strict) {
          if (!tMatch) continue;
          if (!aMatch && (durDiff === null || durDiff > 20)) continue;
        }

        let score = 0;
        if (tMatch) score += 35;
        if (aMatch) score += 40;
        if (durDiff !== null) {
          if (durDiff <= 3) score += 30;
          else if (durDiff <= 10) score += 16;
          else if (durDiff <= 20) score += 6;
          else score -= 20;
        }
        ranked.push({ id: s.id, score });
      }

      ranked.sort((a, b) => b.score - a.score);
      for (const cand of ranked.slice(0, 2)) {
        const res = await fetchNeteaseLyricById(cand.id);
        if (res) return res;
      }
    } catch {
      // try next query
    }
  }
  return null;
}

export async function GET(req: Request) {
  const auth = checkAuth(req, new URL(req.url));
  if (!auth.ok) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const id = (searchParams.get("id") || "").trim();
  const title = (searchParams.get("title") || "").trim();
  const artist = (searchParams.get("artist") || "").trim();
  const album = (searchParams.get("album") || "").trim();
  const duration = Number(searchParams.get("duration") || "0");
  const refresh = searchParams.get("refresh") === "1";

  if (!title) {
    return NextResponse.json({ synced: false, lines: [], plain: "", source: "none" });
  }

  // 1. Always check local .lrc sidecar file first (instant & user-editable)
  const local = await readLocalLrc(auth.user?.id, id);
  if (local) return NextResponse.json(local);

  const cacheKey = (id || `${artist}_${title}`).replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]/g, "_").slice(0, 120);
  const cacheFile = path.join(CACHE_DIR, `${cacheKey}.json`);

  if (!refresh) {
    try {
      const cached = await fs.readFile(cacheFile, "utf-8");
      const parsed = JSON.parse(cached) as LyricsPayload;
      if (parsed && Array.isArray(parsed.lines)) {
        if (parsed.lines.length > 0) {
          return NextResponse.json(parsed);
        }
        // Expire negative ("none") cache entries after TTL so misses self-heal
        if (parsed.cachedAt && Date.now() - parsed.cachedAt < NEGATIVE_CACHE_TTL_MS) {
          return NextResponse.json(parsed);
        }
      }
    } catch {
      /* cache miss */
    }
  }

  const cleanTitle = cleanTitleForSearch(title);
  const artistCandidates = buildArtistCandidates(artist);

  const result: LyricsPayload =
    (await fetchFromLrclib(title, cleanTitle, artistCandidates, album, duration)) ??
    (await fetchFromNetease(cleanTitle, artistCandidates, duration)) ??
    { synced: false, lines: [], plain: "", source: "none", cachedAt: Date.now() };

  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(cacheFile, JSON.stringify({ ...result, cachedAt: Date.now() }), "utf-8");
  } catch {
    /* ignore cache write failure */
  }

  return NextResponse.json(result);
}
