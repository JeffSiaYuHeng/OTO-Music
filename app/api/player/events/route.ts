import { NextResponse } from 'next/server';
import { subscribe, replaySince } from '@/src/player/state';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Server-sent events: the channel the server uses to tell a browser to play,
 * pause, skip or seek.
 *
 * SSE rather than a WebSocket because the traffic is one-directional
 * (server → client) and SSE reconnects on its own, which matters on a phone
 * that sleeps.
 *
 * `?since=<seq>` replays missed commands, so a client that was backgrounded or
 * just loaded still obeys a control issued moments earlier.
 */
export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const since = Number(url.searchParams.get('since') ?? '0') || 0;

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          /* the client went away; cleanup runs on cancel */
        }
      };

      controller.enqueue(encoder.encode(': connected\n\n'));

      // Commands issued before this client connected.
      for (const envelope of replaySince(since)) send(envelope);

      unsubscribe = subscribe(send);

      // A comment every 25s keeps proxies and mobile radios from dropping the
      // connection during quiet stretches.
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          /* ignore */
        }
      }, 25_000);
    },
    cancel() {
      unsubscribe?.();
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
