import { NextResponse } from "next/server";
import { checkAuth } from "@/src/core/auth";
import { getUserScope } from "@/src/core/users";
import { safeJoin } from "@/src/core/path-guard";
import {
  buildArtistCandidates,
  cleanTitleForSearch,
  isDistinctiveTitle,
  scoreLyricCandidate,
  toSimplifiedCjk,
} from "@/src/library/lyrics-match";
import fs from "node:fs/promises";
import path from "node:path";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface LyricLine {
  time: number;
  text: string;
}

interface LyricsPayload {
  v?: number;
  synced: boolean;
  lines: LyricLine[];
  plain: string;
  source: "local" | "lrclib" | "netease" | "kugou" | "none";
  cachedAt?: number;
}

const LYRICS_CACHE_VERSION = 3;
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
  strictTitleOnly: boolean,
): LyricsPayload | null {
  if (!Array.isArray(list) || list.length === 0) return null;

  const scored: Array<{ item: LrclibRecord; score: number }> = [];
  for (const item of list) {
    if (!item.syncedLyrics && !item.plainLyrics) continue;
    const score = scoreLyricCandidate({
      candidateTitle: item.trackName,
      candidateArtist: item.artistName,
      candidateDurationSec: item.duration,
      hasSynced: Boolean(item.syncedLyrics),
      targetCleanTitle: cleanTitle,
      artistCandidates,
      targetDurationSec: duration,
      strictTitleOnly,
    });
    if (score >= 0) scored.push({ item, score });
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

  // 2. Fuzzy search across cleaned title (+ Simplified CJK variant) & artist variants
  const simpTitle = toSimplifiedCjk(cleanTitle);
  const queries: string[] = [];
  for (const artist of artistCandidates.slice(0, 3)) {
    queries.push(`${cleanTitle} ${artist}`.trim());
  }
  if (simpTitle !== cleanTitle && primaryArtist) {
    queries.push(`${simpTitle} ${toSimplifiedCjk(primaryArtist)}`.trim());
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

  const simpTitle = toSimplifiedCjk(cleanTitle);
  const queries: Array<{ q: string; strict: boolean }> = [];
  for (const a of artistCandidates.slice(0, 2)) {
    queries.push({ q: `${cleanTitle} ${a}`.trim(), strict: false });
  }
  if (simpTitle !== cleanTitle && artistCandidates[0]) {
    queries.push({ q: `${simpTitle} ${toSimplifiedCjk(artistCandidates[0])}`.trim(), strict: false });
  }
  if (isDistinctiveTitle(cleanTitle)) {
    queries.push({ q: simpTitle, strict: true });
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
        const artistsJoined = (s.ar ?? []).map((x) => x.name ?? "").join(" ");
        const durSec = s.dt ? s.dt / 1000 : 0;
        const score = scoreLyricCandidate({
          candidateTitle: s.name,
          candidateArtist: artistsJoined,
          candidateDurationSec: durSec,
          hasSynced: true,
          targetCleanTitle: cleanTitle,
          artistCandidates,
          targetDurationSec: duration,
          strictTitleOnly: strict,
        });
        if (score >= 0) ranked.push({ id: s.id, score });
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

interface KugouSongItem {
  songname?: string;
  singername?: string;
  duration?: number;
  hash?: string;
}

async function fetchFromKugou(
  cleanTitle: string,
  artistCandidates: string[],
  duration: number,
): Promise<LyricsPayload | null> {
  const headers = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  };
  const simpTitle = toSimplifiedCjk(cleanTitle);
  const primaryArtist = toSimplifiedCjk(artistCandidates[0] ?? "");
  const keyword = primaryArtist ? `${simpTitle} ${primaryArtist}`.trim() : simpTitle;

  try {
    const sRes = await fetch(
      `https://mobileservice.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(keyword)}&page=1&pagesize=5`,
      { headers, signal: AbortSignal.timeout(4500) },
    );
    if (!sRes.ok) return null;
    const sJson = (await sRes.json()) as { data?: { info?: KugouSongItem[] } };
    const list = sJson.data?.info;
    if (!Array.isArray(list) || list.length === 0) return null;

    const ranked: Array<{ item: KugouSongItem; score: number }> = [];
    for (const item of list) {
      if (!item.hash) continue;
      const score = scoreLyricCandidate({
        candidateTitle: item.songname,
        candidateArtist: item.singername,
        candidateDurationSec: item.duration,
        hasSynced: true,
        targetCleanTitle: cleanTitle,
        artistCandidates,
        targetDurationSec: duration,
        strictTitleOnly: !primaryArtist,
      });
      if (score >= 0) ranked.push({ item, score });
    }
    ranked.sort((a, b) => b.score - a.score);

    for (const { item } of ranked.slice(0, 2)) {
      const durMs = Math.round((item.duration || duration || 180) * 1000);
      const candRes = await fetch(
        `https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=${durMs}&hash=${encodeURIComponent(item.hash!)}`,
        { headers, signal: AbortSignal.timeout(4000) },
      );
      if (!candRes.ok) continue;
      const candJson = (await candRes.json()) as {
        candidates?: Array<{ id?: string; accesskey?: string }>;
      };
      const top = candJson.candidates?.[0];
      if (!top?.id || !top?.accesskey) continue;

      const dlRes = await fetch(
        `https://lyrics.kugou.com/download?ver=1&client=pc&id=${encodeURIComponent(top.id)}&accesskey=${encodeURIComponent(top.accesskey)}&fmt=lrc`,
        { headers, signal: AbortSignal.timeout(4000) },
      );
      if (!dlRes.ok) continue;
      const dlJson = (await dlRes.json()) as { content?: string };
      if (!dlJson.content) continue;
      const rawLrc = Buffer.from(dlJson.content, "base64").toString("utf-8");
      const lines = parseLrc(rawLrc);
      if (lines.length > 0) {
        return { synced: true, lines, plain: rawLrc, source: "kugou" };
      }
      const plainLines = toPlainLines(rawLrc);
      if (plainLines.length > 0) {
        return { synced: false, lines: plainLines, plain: rawLrc, source: "kugou" };
      }
    }
  } catch {
    // ignore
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
      if (parsed && parsed.v === LYRICS_CACHE_VERSION && Array.isArray(parsed.lines)) {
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

  let result: LyricsPayload | null = await fetchFromLrclib(
    title,
    cleanTitle,
    artistCandidates,
    album,
    duration,
  );
  // Don't short-circuit on unsynced plain lyrics; prefer a synced match if available
  if (!result || !result.synced) {
    const netease = await fetchFromNetease(cleanTitle, artistCandidates, duration);
    if (netease && (netease.synced || !result)) result = netease;
  }
  if (!result || !result.synced) {
    const kugou = await fetchFromKugou(cleanTitle, artistCandidates, duration);
    if (kugou && (kugou.synced || !result)) result = kugou;
  }
  if (!result) {
    result = { synced: false, lines: [], plain: "", source: "none", cachedAt: Date.now() };
  }

  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(
      cacheFile,
      JSON.stringify({ ...result, v: LYRICS_CACHE_VERSION, cachedAt: Date.now() }),
      "utf-8",
    );
  } catch {
    /* ignore cache write failure */
  }

  return NextResponse.json(result);
}
