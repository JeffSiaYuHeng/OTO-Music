import { NextResponse } from 'next/server';
import { checkAuth } from './auth';

export interface HandlerCtx {
  req: Request;
  url: URL;
  params: Record<string, string>;
}

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ ok: true, data }, init);
}

export function jsonError(message: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/**
 * Wrap a route handler with token auth and uniform error handling.
 * Set `options.public` for endpoints that must stay open (health probe).
 */
export function withAuth(
  handler: (ctx: HandlerCtx) => Promise<Response>,
  options: { public?: boolean } = {},
) {
  return async (req: Request, routeCtx: { params: Promise<Record<string, string>> }): Promise<Response> => {
    const url = new URL(req.url);
    const params = (await routeCtx.params) ?? {};

    let setCookie: string | undefined;
    if (!options.public) {
      const auth = checkAuth(req, url);
      if (!auth.ok) return jsonError(auth.message ?? 'Unauthorized', auth.status ?? 401);
      setCookie = auth.setCookie;
    }

    try {
      const res = await handler({ req, url, params });
      if (setCookie) res.headers.append('set-cookie', setCookie);
      return res;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status = /not found/i.test(message) ? 404 : /exists/i.test(message) ? 409 : 400;
      return jsonError(message, status);
    }
  };
}
