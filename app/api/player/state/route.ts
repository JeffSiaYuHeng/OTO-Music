import { withAuth, jsonOk } from '@/src/core/api';
import { getNowPlaying, setNowPlaying, clientCount } from '@/src/player/state';
import { getActiveDeviceId, isActivePlayer, touchDevice } from '@/src/player/devices';
import type { NowPlaying } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** What is playing right now, and how many clients are listening. */
export const GET = withAuth(async () =>
  jsonOk({ nowPlaying: getNowPlaying(), clients: clientCount() }),
);

/**
 * POST { id, title, position, playing, volume, ... } — a client reports state.
 *
 * **Only the active player's report is authoritative.** Before this, every open
 * tab reported its own position, and the last write won: opening the app on a
 * phone while the host was playing made the server claim the phone's track at
 * the phone's volume. A remote has no audio element worth reporting.
 */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => ({}))) as Partial<NowPlaying> & { deviceId?: string };

  if (!body.id || !body.title) {
    return jsonOk({ accepted: false, reason: 'id and title are required' });
  }

  if (body.deviceId) touchDevice(body.deviceId);

  // A device that is not the active player is a remote: it has no audio of its
  // own, so its state is not the truth.
  if (body.deviceId && !isActivePlayer(body.deviceId)) {
    return jsonOk({
      accepted: false,
      reason: 'not the active player',
      activeId: getActiveDeviceId(),
      nowPlaying: getNowPlaying(),
    });
  }

  // When no device has been registered at all, accept the report so a
  // single-device install still works.
  if (!body.deviceId && getActiveDeviceId() !== null) {
    return jsonOk({
      accepted: false,
      reason: 'state reports must identify their device',
      activeId: getActiveDeviceId(),
    });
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
    volume: body.volume ?? 0.5,
  });
  return jsonOk({ accepted: true, nowPlaying: next });
});
