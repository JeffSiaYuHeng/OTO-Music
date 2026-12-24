import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { NextResponse } from 'next/server';
import { checkAuth } from '@/src/core/auth';
import { requireBinary } from '@/src/core/binaries';

const execFileAsync = promisify(execFile);

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const STREAM_TTL_MS = 10 * 60 * 1000;
const streamCache = new Map<string, { url: string; expiresAt: number }>();

function isAllowedCandidateUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'youtu.be' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube.com' ||
      host === 'soundcloud.com' ||
      host.endsWith('.soundcloud.com')
    );
  } catch {
    return false;
  }
}

async function resolveStreamUrl(candidateUrl: string): Promise<string | null> {
  const hit = streamCache.get(candidateUrl);
  if (hit && hit.expiresAt > Date.now()) return hit.url;

  const ytdlp = requireBinary(process.env.YTDLP_BIN, 'yt-dlp');
  try {
    const { stdout } = await execFileAsync(
      ytdlp,
      [
        '--no-playlist',
        '--no-warnings',
        '-f',
        'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
        '-g',
        candidateUrl,
      ],
      { timeout: 12_000, maxBuffer: 1024 * 512 },
    );
    const streamUrl = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => /^https?:\/\//i.test(l));
    if (!streamUrl) return null;
    if (streamCache.size > 100) streamCache.clear();
    streamCache.set(candidateUrl, { url: streamUrl, expiresAt: Date.now() + STREAM_TTL_MS });
    return streamUrl;
  } catch {
    return null;
  }
}

export async function GET(req: Request): Promise<Response> {
  const reqUrl = new URL(req.url);
  const auth = checkAuth(req, reqUrl);
  if (!auth.ok || !auth.user) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const candidateUrl = (reqUrl.searchParams.get('url') ?? '').trim();
  if (!candidateUrl || !isAllowedCandidateUrl(candidateUrl)) {
    return new NextResponse('Invalid candidate URL', { status: 400 });
  }

  const streamUrl = await resolveStreamUrl(candidateUrl);
  if (!streamUrl) {
    return new NextResponse('Preview unavailable', { status: 404 });
  }

  const upstreamHeaders = new Headers();
  const range = req.headers.get('range');
  if (range) upstreamHeaders.set('range', range);

  try {
    const upstream = await fetch(streamUrl, {
      headers: upstreamHeaders,
      signal: AbortSignal.timeout(15_000),
    });
    if (!upstream.ok && upstream.status !== 206) {
      streamCache.delete(candidateUrl);
      return new NextResponse('Upstream stream error', { status: 502 });
    }

    const resHeaders = new Headers();
    const contentType = upstream.headers.get('content-type') || 'audio/mp4';
    resHeaders.set('content-type', contentType);
    const contentLength = upstream.headers.get('content-length');
    if (contentLength) resHeaders.set('content-length', contentLength);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) resHeaders.set('content-range', contentRange);
    resHeaders.set('accept-ranges', 'bytes');
    resHeaders.set('cache-control', 'private, max-age=300');

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: resHeaders,
    });
  } catch {
    return new NextResponse('Preview stream failed', { status: 504 });
  }
}
