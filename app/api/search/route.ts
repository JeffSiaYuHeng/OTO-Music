import { NextResponse } from "next/server";
import { checkAuth } from "@/src/core/auth";
import { getUserScope } from "@/src/core/users";
import { scanLibrary } from "@/src/library/catalog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface ItunesItem {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackTimeMillis?: number;
  previewUrl?: string;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const auth = checkAuth(req, url);
  if (!auth.ok || !auth.user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const scope = getUserScope(auth.user.id);
  const q = (url.searchParams.get("q") || "").trim();
  if (!q) return NextResponse.json({ results: [] });

  const hasCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(q);
  const country = hasCjk ? "TW" : "US";

  try {
    const [res, library] = await Promise.all([
      fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=14&country=${country}`,
        { signal: AbortSignal.timeout(5500) },
      ),
      scanLibrary(scope).catch(() => []),
    ]);

    if (!res.ok) return NextResponse.json({ results: [] });
    const data = (await res.json()) as { results?: ItunesItem[] };

    const libKeys = new Set(
      library.map((s) => `${(s.artist || "").toLowerCase().trim()}::${(s.title || "").toLowerCase().trim()}`),
    );

    const results = (data.results || [])
      .filter((item) => item.trackName && item.artistName)
      .map((item) => {
        const title = item.trackName || "";
        const artist = item.artistName || "";
        const key = `${artist.toLowerCase().trim()}::${title.toLowerCase().trim()}`;
        return {
          id: String(item.trackId || `${artist}-${title}`),
          title,
          artist,
          album: item.collectionName || "Single",
          year: item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : undefined,
          duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
          coverUrl: item.artworkUrl100 ? item.artworkUrl100.replace("100x100bb", "600x600bb") : "",
          previewUrl: item.previewUrl || "",
          query: `${artist} - ${title}`,
          inLibrary: libKeys.has(key),
        };
      });

    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ results: [] });
  }
}
