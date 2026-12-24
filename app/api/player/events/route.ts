import { NextResponse } from 'next/server';
import { checkAuth } from '@/src/core/auth';
import { subscribeUserEvents } from '@/src/core/events';
import { subscribe, subscribeState, replaySince, getNowPlaying, getLatestSeq } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const auth = checkAuth(req, url);
  if (!auth.ok || !auth.user) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  const userId = auth.user.id;
  const hasSince = url.searchParams.has('since');
  const since = Number(url.searchParams.get('since') ?? '0') || 0;

  const encoder = new TextEncoder();
  let unsubscribeCmd: (() => void) | null = null;
  let unsubscribeState: (() => void) | null = null;
  let unsubscribeUser: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          /* client closed */
        }
      };

      controller.enqueue(encoder.encode(': connected\n\n'));
      send({ type: 'hello', seq: getLatestSeq(userId), nowPlaying: getNowPlaying(userId) });

      if (hasSince) {
        for (const envelope of replaySince(since, userId)) {
          send({ type: 'command', ...envelope });
        }
      }

      unsubscribeCmd = subscribe((envelope) => send({ type: 'command', ...envelope }), userId);
      unsubscribeState = subscribeState((nowPlaying) => send({ type: 'state', nowPlaying }), userId);
      unsubscribeUser = subscribeUserEvents(userId, (ev) => send(ev));

      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          /* ignore */
        }
      }, 25_000);
    },
    cancel() {
      unsubscribeCmd?.();
      unsubscribeState?.();
      unsubscribeUser?.();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new NextResponse(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  });
}
