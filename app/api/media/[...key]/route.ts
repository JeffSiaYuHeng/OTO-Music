import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { checkAuth } from '@/src/core/auth';
import { getUserScope } from '@/src/core/users';
import { safeJoin } from '@/src/core/path-guard';
import { getOrCreateThumb } from '@/src/library/thumbs';
import { mimeFor } from '@/src/storage/local';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const ALLOWED_WIDTHS = new Set([160, 320, 512]);

function makeEtag(size: number, mtimeMs: number, suffix = ''): string {
  return `"${size.toString(36)}-${Math.floor(mtimeMs).toString(36)}${suffix}"`;
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ key: string[] }> },
): Promise<Response> {
  const url = new URL(req.url);
  const auth = checkAuth(req, url);
  if (!auth.ok || !auth.user) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const scope = getUserScope(auth.user.id);
  const { key } = await ctx.params;
  const rel = decodeURIComponent((key ?? []).join('/'));

  let full: string;
  try {
    full = safeJoin(scope.songsDir, rel);
  } catch {
    return new NextResponse('Forbidden', { status: 403 });
  }

  const stat = await fsp.stat(full).catch(() => null);
  if (!stat?.isFile()) return new NextResponse('Not found', { status: 404 });

  // On-demand square thumbnail for cover images (?w=160|320|512, optional &fmt=jpg)
  const ext = path.extname(full).toLowerCase();
  const reqWidth = Number(url.searchParams.get('w') ?? '');
  const reqFmt: 'webp' | 'jpg' = url.searchParams.get('fmt') === 'jpg' ? 'jpg' : 'webp';
  if (IMAGE_EXTS.has(ext) && ALLOWED_WIDTHS.has(reqWidth)) {
    const etag = makeEtag(stat.size, stat.mtimeMs, `-w${reqWidth}${reqFmt === 'jpg' ? '-jpg' : ''}`);
    const ifNoneMatch = req.headers.get('if-none-match');
    const thumbHeaders = new Headers({
      'content-type': reqFmt === 'jpg' ? 'image/jpeg' : 'image/webp',
      'etag': etag,
      'cache-control': 'private, max-age=2592000, stale-while-revalidate=604800',
      'vary': 'Cookie',
    });

    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, { status: 304, headers: thumbHeaders });
    }

    const thumbPath = await getOrCreateThumb(full, scope.cacheDir, rel, stat.mtimeMs, reqWidth, reqFmt);
    if (thumbPath) {
      try {
        const buf = await fsp.readFile(thumbPath);
        thumbHeaders.set('content-length', String(buf.byteLength));
        return new NextResponse(new Uint8Array(buf), { status: 200, headers: thumbHeaders });
      } catch {
        // fall through to original image
      }
    }
  }

  const etag = makeEtag(stat.size, stat.mtimeMs);
  const headers = new Headers({
    'content-type': mimeFor(full),
    'accept-ranges': 'bytes',
    'etag': etag,
    // Private only: never let shared CDN caches serve one user's media to another.
    'cache-control': 'private, max-age=604800, stale-while-revalidate=86400',
    'vary': 'Cookie',
  });

  const range = req.headers.get('range');
  if (!range) {
    const ifNoneMatch = req.headers.get('if-none-match');
    if (ifNoneMatch && ifNoneMatch === etag) {
      return new NextResponse(null, { status: 304, headers });
    }
  }

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (!match[1] && match[2]) {
        // Suffix byte-range request: bytes=-N
        const suffixLen = Number(match[2]);
        start = Math.max(0, stat.size - suffixLen);
        end = stat.size - 1;
      }
      if (start > end || start >= stat.size) {
        return new NextResponse('Range Not Satisfiable', {
          status: 416,
          headers: { 'content-range': `bytes */${stat.size}` },
        });
      }
      // Cap open-ended Range chunks at 16 MiB and emit an exact Content-Length
      // so normal-length tracks stream in a single request without mid-song chunk stalls
      // while Safari AVPlayer / Chrome <audio> still receive Content-Length on 206 responses.
      const MAX_RANGE_CHUNK = 16 * 1024 * 1024;
      if (!match[2] && end - start + 1 > MAX_RANGE_CHUNK) {
        end = start + MAX_RANGE_CHUNK - 1;
      }
      const chunkLen = end - start + 1;
      headers.set('content-range', `bytes ${start}-${end}/${stat.size}`);
      headers.set('content-length', String(chunkLen));
      if (chunkLen <= 4 * 1024 * 1024) {
        const fh = await fsp.open(full, 'r');
        try {
          const buf = Buffer.allocUnsafe(chunkLen);
          let totalRead = 0;
          while (totalRead < chunkLen) {
            const { bytesRead } = await fh.read(buf, totalRead, chunkLen - totalRead, start + totalRead);
            if (bytesRead === 0) break;
            totalRead += bytesRead;
          }
          const view = totalRead === chunkLen ? buf : buf.subarray(0, totalRead);
          headers.set('content-length', String(view.byteLength));
          headers.set('content-range', `bytes ${start}-${start + view.byteLength - 1}/${stat.size}`);
          return new NextResponse(new Uint8Array(view), { status: 206, headers });
        } finally {
          await fh.close();
        }
      }
      const stream = fs.createReadStream(full, { start, end, highWaterMark: 64 * 1024 });
      req.signal.addEventListener('abort', () => stream.destroy(), { once: true });
      return new NextResponse(Readable.toWeb(stream) as ReadableStream, { status: 206, headers });
    }
  }

  headers.set('content-length', String(stat.size));
  const stream = fs.createReadStream(full, { highWaterMark: 64 * 1024 });
  req.signal.addEventListener('abort', () => stream.destroy(), { once: true });
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, { status: 200, headers });
}
