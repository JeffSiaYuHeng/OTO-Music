import { NextResponse } from 'next/server';
import { subscribe, subscribeState, replaySince, getNowPlaying, getLatestSeq } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const hasSince = url.searchParams.has('since');
  const since = Number(url.searchParams.get('since') ?? '0') || 0;

  const encoder = new TextEncoder();
  let unsubscribeCmd: (() => void) | null = null;
  let unsubscribeState: (() => void) | null = null;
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

      // Always send current nowPlaying + latest seq so remotes sync immediately
      // without replaying stale commands on fresh page load.
      send({ type: 'hello', seq: getLatestSeq(), nowPlaying: getNowPlaying() });

      // Only replay missed commands when explicitly reconnecting with ?since=
      if (hasSince) {
        for (const envelope of replaySince(since)) {
          send({ type: 'command', ...envelope });
        }
      }

      unsubscribeCmd = subscribe((envelope) => send({ type: 'command', ...envelope }));
      unsubscribeState = subscribeState((nowPlaying) => send({ type: 'state', nowPlaying }));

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
