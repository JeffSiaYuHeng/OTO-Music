import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { issue, getNowPlaying, clientCount } from '@/src/player/state';
import type { Command } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Issue a transport command.
 *
 * POST { action: 'play'|'pause'|'toggle'|'next'|'previous'|'seek'|'volume'|'stop', ... }
 *
 * The command is broadcast on the SSE channel; this endpoint returns as soon as
 * it is queued, because the client applies it asynchronously. `clients` in the
 * response tells the caller whether anything was listening — a command issued
 * with zero clients will still replay when one connects.
 */
export const POST = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => null)) as
    | { action?: string; id?: string; position?: number; volume?: number }
    | null;

  if (!body?.action) return jsonError('action is required', 400);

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
    nowPlaying: getNowPlaying(),
  });
});
