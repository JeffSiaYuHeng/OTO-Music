import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import {
  upsertDevice,
  listDevices,
  setActiveDevice,
  removeDevice,
  getActiveDeviceId,
} from '@/src/player/devices';
import { getNowPlaying, issue } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = withAuth(async ({ user }) =>
  jsonOk({ devices: listDevices(user.id), activeId: getActiveDeviceId(user.id) }),
);

export const POST = withAuth(async ({ req, user }) => {
  const body = (await req.json().catch(() => null)) as
    | { id?: string; name?: string; platform?: string; action?: string }
    | null;

  if (!body?.id) return jsonError('id is required', 400);

  if (body.action === 'transfer') {
    const from = getActiveDeviceId(user.id);
    const device = setActiveDevice(body.id, user.id);
    if (!device) return jsonError('unknown device', 404);
    if (from !== body.id) {
      issue({ type: 'transfer', to: body.id, from, nowPlaying: getNowPlaying(user.id) }, user.id);
    }
    return jsonOk({
      transferredTo: device,
      devices: listDevices(user.id),
      activeId: getActiveDeviceId(user.id),
    });
  }

  if (body.action === 'leave') {
    removeDevice(body.id, user.id);
    return jsonOk({ left: body.id, activeId: getActiveDeviceId(user.id) });
  }

  const device = upsertDevice(
    {
      id: body.id,
      name: body.name ?? 'Unknown device',
      platform: (body.platform as 'web' | 'ios' | 'android' | 'macos' | 'windows' | 'linux') ?? 'web',
    },
    user.id,
  );
  return jsonOk({
    device,
    devices: listDevices(user.id),
    activeId: getActiveDeviceId(user.id),
  });
});
