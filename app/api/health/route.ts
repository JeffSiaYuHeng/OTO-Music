import { jsonOk } from '@/src/core/api';
import { binaryReport } from '@/src/core/binaries';
import { publicSettings } from '@/src/core/settings';
import { readCatalog } from '@/src/library/catalog';
import { taskStats } from '@/src/download/jobs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Public liveness probe: no token required so uptime checks stay simple. */
export async function GET(): Promise<Response> {
  const catalog = await readCatalog().catch(() => ({ generatedAt: 0, songs: [] }));
  return jsonOk({
    service: 'oto-music',
    version: '2.0.0',
    songs: catalog.songs.length,
    catalogGeneratedAt: catalog.generatedAt,
    running: taskStats.running,
    queued: taskStats.queued,
    binaries: binaryReport(),
    settings: publicSettings(),
  });
}
