import { withAuth, jsonOk } from '@/src/core/api';
import { getNowPlaying, setNowPlaying, clientCount } from '@/src/player/state';
import type { NowPlaying } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** What is playing right now, and how many clients are listening. */
export const GET = withAuth(async () =>
  jsonOk({ nowPlaying: getNowPlaying(), clients: clientCount() }),
);

/**
 * POST { position, playing, volume, ... } — the player reports its own state.
 *
 * The browser is the source of truth for position: only it knows how far the
 * audio element has advanced. The server records it so MCP tools can answer
 * "what is playing" without polling a DOM.
 */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => ({}))) as Partial<NowPlaying>;
  if (!body.id || !body.title) {
    return jsonOk({ accepted: false, reason: 'id and title are required' });
  }
  const next = setNowPlaying({
    id: body.id,
    title: body.title,
    artist: body.artist ?? '',
    album: body.album ?? '',
    duration: body.duration ?? 0,
    coverUrl: body.coverUrl,
    position: body.position ?? 0,
    playing: Boolean(body.playing),
    volume: body.volume ?? 0.85,
  });
  return jsonOk({ accepted: true, nowPlaying: next });
});
