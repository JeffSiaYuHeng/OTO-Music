import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { SONGS_DIR } from '@/src/core/config';
import { safeJoin } from '@/src/core/path-guard';
import { mimeFor } from '@/src/storage/local';

export const runtime = 'nodejs';

/**
 * Range-aware static file serving for audio and covers. Uses the StorageDriver
 * path only for the URL shape; the bytes come straight off disk here so we can
 * honour HTTP Range requests (needed for seeking in the mini player).
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ key: string[] }> },
): Promise<Response> {
  const { key } = await ctx.params;
  const rel = decodeURIComponent((key ?? []).join('/'));

  let full: string;
  try {
    full = safeJoin(SONGS_DIR, rel);
  } catch {
    return new NextResponse('Forbidden', { status: 403 });
  }

  const stat = await fs.stat(full).catch(() => null);
  if (!stat?.isFile()) return new NextResponse('Not found', { status: 404 });

  const headers = new Headers({
    'content-type': mimeFor(full),
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=31536000, immutable',
  });

  const range = req.headers.get('range');
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start > end || start >= stat.size) {
        return new NextResponse('Range Not Satisfiable', {
          status: 416,
          headers: { 'content-range': `bytes */${stat.size}` },
        });
      }
      const buf = await fs.readFile(full);
      const slice = buf.subarray(start, end + 1);
      headers.set('content-range', `bytes ${start}-${end}/${stat.size}`);
      headers.set('content-length', String(slice.byteLength));
      return new NextResponse(new Uint8Array(slice), { status: 206, headers });
    }
  }

  headers.set('content-length', String(stat.size));
  const buf = await fs.readFile(full);
  return new NextResponse(new Uint8Array(buf), { status: 200, headers });
}
