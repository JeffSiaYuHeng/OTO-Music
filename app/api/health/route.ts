import { NextResponse } from 'next/server';
import { checkAuth } from '@/src/core/auth';
import { binaryReport } from '@/src/core/binaries';
import { publicSettings } from '@/src/core/settings';
import { readCatalog } from '@/src/library/catalog';
import { taskStats } from '@/src/download/jobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const auth = checkAuth(req, url);

  if (!auth.authenticated || auth.user?.role !== 'admin') {
    return NextResponse.json({ ok: true, status: 'ok', version: '2.0.0' });
  }

  const catalog = await readCatalog();
  return NextResponse.json({
    ok: true,
    status: 'ok',
    version: '2.0.0',
    songs: catalog.songs.length,
    catalogGeneratedAt: catalog.generatedAt,
    running: taskStats.running,
    queued: taskStats.queued,
    binaries: binaryReport(),
    settings: publicSettings(),
  });
}
