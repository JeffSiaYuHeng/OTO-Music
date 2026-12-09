import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { issue, getNowPlaying, clientCount } from '@/src/player/state';
import { getActiveDeviceId, isActivePlayer, touchDevice } from '@/src/player/devices';
import type { Command } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Issue a transport command.
 *
 * POST { action, id?, position?, volume?, deviceId? }
 *
 * A remote device (one that is not the active player) can issue every command;
 * only the active device applies them to its audio element. That is what makes
 * the two-device case behave like Spotify Connect instead of two players racing.
 */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => null)) as
    | { action?: string; id?: string; position?: number; volume?: number; deviceId?: string }
    | null;

  if (!body?.action) return jsonError('action is required', 400);
  if (body.deviceId) touchDevice(body.deviceId);

  let command: Command;
  switch (body.action) {
    case 'play':
      command = { type: 'play', id: body.id };
      break;
    case 'pause':
      command = { type: 'pause' };
      break;
    case 'toggle':
      command = { type: 'toggle' };
      break;
    case 'next':
      command = { type: 'next' };
      break;
    case 'previous':
      command = { type: 'previous' };
      break;
    case 'seek': {
      const position = Number(body.position);
      if (!Number.isFinite(position) || position < 0) return jsonError('position must be a positive number', 400);
      command = { type: 'seek', position };
      break;
    }
    case 'volume': {
      const volume = Number(body.volume);
      if (!Number.isFinite(volume) || volume < 0 || volume > 1) return jsonError('volume must be 0..1', 400);
      command = { type: 'volume', volume };
      break;
    }
    case 'stop':
      command = { type: 'stop' };
      break;
    default:
      return jsonError(`unknown action: ${body.action}`, 400);
  }

  const envelope = issue(command);
  return jsonOk({
    issued: envelope,
    clients: clientCount(),
    activeId: getActiveDeviceId(),
    fromActiveDevice: body.deviceId ? isActivePlayer(body.deviceId) : null,
    nowPlaying: getNowPlaying(),
  });
});
