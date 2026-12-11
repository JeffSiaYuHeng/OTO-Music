import { NextResponse } from 'next/server';
import { checkAuth } from './auth';
import { getAdminUserSync, getUserScope, type UserAccount, type UserScope } from './users';

export interface HandlerCtx {
  req: Request;
  url: URL;
  params: Record<string, string>;
  user: UserAccount;
  scope: UserScope;
  profileId?: string;
}

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ ok: true, data }, { status });
}

export function jsonError(message: string, status = 400): NextResponse {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/**
 * Wrap a route handler with authentication, per-user scope injection, and
 * uniform error handling.
 */
export function withAuth(
  handler: (ctx: HandlerCtx) => Promise<Response>,
  options: { public?: boolean; adminOnly?: boolean } = {},
) {
  return async (req: Request, routeCtx: { params: Promise<Record<string, string>> }): Promise<Response> => {
    const url = new URL(req.url);
    const params = (await routeCtx?.params) ?? {};

    let setCookie: string | undefined;
    let user: UserAccount;
    let profileId: string | undefined;

    if (options.public) {
      const auth = checkAuth(req, url);
      user = auth.ok && auth.user ? auth.user : getAdminUserSync();
      profileId = auth.profileId;
    } else {
      const auth = checkAuth(req, url);
      if (!auth.ok || !auth.user) return jsonError(auth.message ?? 'Unauthorized', auth.status ?? 401);
      if (options.adminOnly && auth.user.role !== 'admin') {
        return jsonError('Admin privileges required', 403);
      }
      user = auth.user;
      profileId = auth.profileId;
      setCookie = auth.setCookie;
    }

    try {
      const scope = getUserScope(user.id);
      const res = await handler({ req, url, params, user, scope, profileId });
      if (setCookie) res.headers.append('set-cookie', setCookie);
      return res;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const status = /not found/i.test(message) ? 404 : /exists/i.test(message) ? 409 : 400;
      return jsonError(message, status);
    }
  };
}
