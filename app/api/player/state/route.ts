import { withAuth, jsonOk } from '@/src/core/api';
import { getNowPlaying, setNowPlaying, clientCount } from '@/src/player/state';
import { getActiveDeviceId, isActivePlayer, touchDevice } from '@/src/player/devices';
import type { NowPlaying } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ user }) =>
  jsonOk({ nowPlaying: getNowPlaying(user.id), clients: clientCount(user.id) }),
);

export const POST = withAuth(async ({ req, user }) => {
  const body = (await req.json().catch(() => ({}))) as Partial<NowPlaying> & { deviceId?: string };

  if (!body.id || !body.title) {
    return jsonOk({ accepted: false, reason: 'id and title are required' });
  }

  if (body.deviceId) touchDevice(body.deviceId, user.id);

  if (body.deviceId && !isActivePlayer(body.deviceId, user.id)) {
    return jsonOk({
      accepted: false,
      reason: 'not the active player',
      activeId: getActiveDeviceId(user.id),
      nowPlaying: getNowPlaying(user.id),
    });
  }

  if (!body.deviceId && getActiveDeviceId(user.id) !== null) {
    return jsonOk({
      accepted: false,
      reason: 'state reports must identify their device',
      activeId: getActiveDeviceId(user.id),
    });
  }

  const next = setNowPlaying(
    {
      id: body.id,
      title: body.title,
      artist: body.artist ?? '',
      album: body.album ?? '',
      duration: body.duration ?? 0,
      coverUrl: body.coverUrl,
      position: body.position ?? 0,
      playing: Boolean(body.playing),
      volume: body.volume ?? 0.5,
    },
    user.id,
  );
  return jsonOk({ accepted: true, nowPlaying: next });
});
