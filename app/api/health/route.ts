import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { checkAuth } from '@/src/core/auth';
import { binaryReport } from '@/src/core/binaries';
import { publicSettings } from '@/src/core/settings';
import { readCatalog } from '@/src/library/catalog';
import { taskStats } from '@/src/download/jobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

let cachedBuildId: string | null = null;
function getBuildId(): string {
  if (cachedBuildId) return cachedBuildId;
  try {
    cachedBuildId = fs.readFileSync(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf-8').trim();
  } catch {
    cachedBuildId = 'dev';
  }
  return cachedBuildId;
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const auth = checkAuth(req, url);
  const buildId = getBuildId();

  if (!auth.authenticated || auth.user?.role !== 'admin') {
    return NextResponse.json({ ok: true, status: 'ok', version: '2.0.0', buildId });
  }

  const catalog = await readCatalog();
  return NextResponse.json({
    ok: true,
    status: 'ok',
    version: '2.0.0',
    buildId,
    songs: catalog.songs.length,
    catalogGeneratedAt: catalog.generatedAt,
    running: taskStats.running,
    queued: taskStats.queued,
    binaries: binaryReport(),
    settings: publicSettings(),
  });
}
