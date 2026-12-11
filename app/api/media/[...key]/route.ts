import fs from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { checkAuth } from '@/src/core/auth';
import { getUserScope } from '@/src/core/users';
import { safeJoin } from '@/src/core/path-guard';
import { mimeFor } from '@/src/storage/local';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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

  const stat = await fs.stat(full).catch(() => null);
  if (!stat?.isFile()) return new NextResponse('Not found', { status: 404 });

  const headers = new Headers({
    'content-type': mimeFor(full),
    'accept-ranges': 'bytes',
    // Private only: never let shared CDN caches serve one user's media to another.
    'cache-control': 'private, max-age=3600',
    'vary': 'Cookie',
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
      const chunkLen = end - start + 1;
      const handle = await fs.open(full, 'r');
      try {
        const buf = Buffer.allocUnsafe(chunkLen);
        const { bytesRead } = await handle.read(buf, 0, chunkLen, start);
        const slice = buf.subarray(0, bytesRead);
        headers.set('content-range', `bytes ${start}-${start + bytesRead - 1}/${stat.size}`);
        headers.set('content-length', String(bytesRead));
        return new NextResponse(new Uint8Array(slice), { status: 206, headers });
      } finally {
        await handle.close();
      }
    }
  }

  headers.set('content-length', String(stat.size));
  const buf = await fs.readFile(full);
  return new NextResponse(new Uint8Array(buf), { status: 200, headers });
}
