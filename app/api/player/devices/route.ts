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

/** Connected devices, active player first. */
export const GET = withAuth(async () =>
  jsonOk({ devices: listDevices(), activeId: getActiveDeviceId() }),
);

/**
 * POST { id, name?, platform? } — register or refresh this device.
 * POST { action: 'transfer', id } — make that device the player.
 * POST { action: 'leave', id }    — this device is going away.
 */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => null)) as
    | { id?: string; name?: string; platform?: string; action?: string }
    | null;

  if (!body?.id) return jsonError('id is required', 400);

  if (body.action === 'transfer') {
    const from = getActiveDeviceId();
    const device = setActiveDevice(body.id);
    if (!device) return jsonError('unknown device', 404);
    if (from !== body.id) {
      issue({ type: 'transfer', to: body.id, from, nowPlaying: getNowPlaying() });
    }
    return jsonOk({ transferredTo: device, activeId: getActiveDeviceId() });
  }

  if (body.action === 'leave') {
    removeDevice(body.id);
    return jsonOk({ left: body.id, activeId: getActiveDeviceId() });
  }

  const device = upsertDevice({
    id: body.id,
    name: body.name ?? 'Unknown device',
    platform: (body.platform as 'web' | 'ios' | 'android' | 'macos' | 'windows' | 'linux') ?? 'web',
  });
  return jsonOk({ device, activeId: getActiveDeviceId() });
});
