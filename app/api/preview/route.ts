import { NextResponse } from "next/server";
import { checkAuth } from "@/src/core/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function isAllowedPreviewHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === "audio-ssl.itunes.apple.com" ||
    h.endsWith(".itunes.apple.com") ||
    h.endsWith(".mzstatic.com")
  );
}

/**
 * Same-origin audio preview proxy for 30s iTunes previews.
 *
 * Why this exists:
 * Apple's preview CDN (`audio-ssl.itunes.apple.com`) serves standard unencrypted
 * AAC MP4 (`ftypM4A `) streams with a legacy `Content-Type: audio/x-m4p` header.
 * Chromium on Linux/Android and Firefox reject `audio/x-m4p` with
 * `MEDIA_ERR_SRC_NOT_SUPPORTED`. Proxying through same-origin rewrites the MIME
 * type to standard `audio/mp4`, forwards byte-range requests, and avoids
 * client-side third-party CDN/tracker blocks.
 */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const auth = checkAuth(req, url);
  if (!auth.ok || !auth.user) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const rawTarget = (url.searchParams.get("url") || "").trim();
  if (!rawTarget) {
    return new NextResponse("Missing url", { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(rawTarget);
  } catch {
    return new NextResponse("Invalid url", { status: 400 });
  }

  if (target.protocol !== "https:" || target.port !== "" || !isAllowedPreviewHost(target.hostname)) {
    return new NextResponse("Forbidden preview host", { status: 403 });
  }

  const forwardHeaders: Record<string, string> = {
    "User-Agent": "Mozilla/5.0 (compatible; OTOMusic/2.0)",
    Accept: "audio/*,*/*;q=0.8",
  };
  const range = req.headers.get("range");
  if (range) {
    forwardHeaders.Range = range;
  }

  try {
    const upstream = await fetch(target.toString(), {
      headers: forwardHeaders,
      signal: AbortSignal.timeout(10000),
    });

    if (!upstream.ok && upstream.status !== 206) {
      return new NextResponse("Upstream preview unavailable", { status: upstream.status || 502 });
    }

    const upstreamType = (upstream.headers.get("content-type") || "").toLowerCase();
    const isMp3 = upstreamType.includes("mpeg") || target.pathname.toLowerCase().endsWith(".mp3");
    const contentType = isMp3 ? "audio/mpeg" : "audio/mp4";

    const headers = new Headers();
    headers.set("Content-Type", contentType);
    headers.set("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
    headers.set("Cache-Control", "private, max-age=3600");

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) headers.set("Content-Length", contentLength);

    const contentRange = upstream.headers.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch {
    return new NextResponse("Preview fetch failed", { status: 502 });
  }
}
