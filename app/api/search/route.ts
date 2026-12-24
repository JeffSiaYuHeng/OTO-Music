import { NextResponse } from "next/server";
import { checkAuth } from "@/src/core/auth";
import { getUserScope } from "@/src/core/users";
import { readCatalog } from "@/src/library/catalog";
import { findDuplicates } from "@/src/library/duplicates";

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
    const [res, catalog] = await Promise.all([
      fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=20&country=${country}`,
        { signal: AbortSignal.timeout(5500) },
      ),
      readCatalog(scope).catch(() => ({ generatedAt: 0, songs: [] })),
    ]);

    if (!res.ok) return NextResponse.json({ results: [] });
    const data = (await res.json()) as { results?: ItunesItem[] };

    const validItems = (data.results || []).filter((item) => item.trackName && item.artistName);
    const queries = validItems.map((item) => `${item.artistName} - ${item.trackName}`);
    const libraryForDupe = catalog.songs.map((s) => ({
      ...s,
      filename: `${s.id}.mp3`,
      sizeBytes: 0,
      hasCover: Boolean(s.coverUrl),
    }));
    const dupes = queries.length > 0 && libraryForDupe.length > 0
      ? findDuplicates(queries, libraryForDupe)
      : {};

    const results = validItems.map((item) => {
      const title = item.trackName || "";
      const artist = item.artistName || "";
      const query = `${artist} - ${title}`;
      return {
        id: String(item.trackId || `${artist}-${title}`),
        title,
        artist,
        album: item.collectionName || "Single",
        year: item.releaseDate ? Number(item.releaseDate.slice(0, 4)) : undefined,
        duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 0,
        coverUrl: item.artworkUrl100 ? item.artworkUrl100.replace("100x100bb", "600x600bb") : "",
        previewUrl: item.previewUrl || "",
        query,
        inLibrary: Boolean(dupes[query]),
      };
    });

    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ results: [] });
  }
}
