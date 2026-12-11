import { NextResponse } from "next/server";
import { checkAuth } from "@/src/core/auth";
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
  source: "lrclib" | "netease" | "none";
}

const CACHE_DIR = path.join(process.cwd(), ".cache", "lyrics");

function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const matches = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
    if (matches.length === 0) continue;
    const text = raw.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, "").trim();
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

async function fetchFromLrclib(title: string, artist: string, album: string, duration: number): Promise<LyricsPayload | null> {
  // 1. Exact get
  try {
    const params = new URLSearchParams({ track_name: title, artist_name: artist });
    if (album && album !== "Unknown Album") params.set("album_name", album);
    if (duration > 0) params.set("duration", String(Math.round(duration)));
    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers: { "User-Agent": "OTO-Music/2.0 (https://github.com/oto-music)" },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const data = (await res.json()) as { syncedLyrics?: string; plainLyrics?: string };
      if (data.syncedLyrics) {
        const lines = parseLrc(data.syncedLyrics);
        if (lines.length > 0) {
          return { synced: true, lines, plain: data.plainLyrics || "", source: "lrclib" };
        }
      }
      if (data.plainLyrics) {
        const lines = data.plainLyrics
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((text, idx) => ({ time: idx * 4, text }));
        if (lines.length > 0) {
          return { synced: false, lines, plain: data.plainLyrics, source: "lrclib" };
        }
      }
    }
  } catch {
    /* fallback to search */
  }

  // 2. Fuzzy search
  try {
    const q = `${title} ${artist}`.trim();
    const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
      headers: { "User-Agent": "OTO-Music/2.0 (https://github.com/oto-music)" },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const list = (await res.json()) as Array<{
      syncedLyrics?: string;
      plainLyrics?: string;
      duration?: number;
    }>;
    if (!Array.isArray(list) || list.length === 0) return null;

    // Prefer synced lyrics with closest duration
    const syncedCandidates = list.filter((x) => Boolean(x.syncedLyrics));
    const pickList = syncedCandidates.length > 0 ? syncedCandidates : list;
    pickList.sort((a, b) => {
      const da = duration > 0 && a.duration ? Math.abs(a.duration - duration) : 999;
      const db = duration > 0 && b.duration ? Math.abs(b.duration - duration) : 999;
      return da - db;
    });
    const best = pickList[0];
    if (best?.syncedLyrics) {
      const lines = parseLrc(best.syncedLyrics);
      if (lines.length > 0) {
        return { synced: true, lines, plain: best.plainLyrics || "", source: "lrclib" };
      }
    }
    if (best?.plainLyrics) {
      const lines = best.plainLyrics
        .split(/\r?\n/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((text, idx) => ({ time: idx * 4, text }));
      if (lines.length > 0) {
        return { synced: false, lines, plain: best.plainLyrics, source: "lrclib" };
      }
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function fetchFromNetease(title: string, artist: string): Promise<LyricsPayload | null> {
  try {
    const q = `${title} ${artist}`.trim();
    const sRes = await fetch(
      `https://music.163.com/api/search/get/web?s=${encodeURIComponent(q)}&type=1&limit=3`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
          Referer: "https://music.163.com/",
        },
        signal: AbortSignal.timeout(4500),
      },
    );
    if (!sRes.ok) return null;
    const sJson = (await sRes.json()) as { result?: { songs?: Array<{ id: number }> } };
    const songId = sJson.result?.songs?.[0]?.id;
    if (!songId) return null;

    const lRes = await fetch(`https://music.163.com/api/song/lyric?id=${songId}&lv=1&kv=1&tv=-1`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        Referer: "https://music.163.com/",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!lRes.ok) return null;
    const lJson = (await lRes.json()) as { lrc?: { lyric?: string } };
    const rawLrc = lJson.lrc?.lyric || "";
    if (!rawLrc) return null;
    const lines = parseLrc(rawLrc);
    if (lines.length > 0) {
      return { synced: true, lines, plain: rawLrc, source: "netease" };
    }
  } catch {
    /* ignore */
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

  if (!title) {
    return NextResponse.json({ synced: false, lines: [], plain: "", source: "none" });
  }

  const cacheKey = (id || `${artist}_${title}`).replace(/[^a-zA-Z0-9_\u4e00-\u9fff-]/g, "_").slice(0, 120);
  const cacheFile = path.join(CACHE_DIR, `${cacheKey}.json`);

  try {
    const cached = await fs.readFile(cacheFile, "utf-8");
    const parsed = JSON.parse(cached) as LyricsPayload;
    if (parsed && Array.isArray(parsed.lines)) {
      return NextResponse.json(parsed);
    }
  } catch {
    /* cache miss */
  }

  const result =
    (await fetchFromLrclib(title, artist, album, duration)) ??
    (await fetchFromNetease(title, artist)) ??
    ({ synced: false, lines: [], plain: "", source: "none" } as LyricsPayload);

  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(cacheFile, JSON.stringify(result), "utf-8");
  } catch {
    /* ignore cache write failure */
  }

  return NextResponse.json(result);
}
