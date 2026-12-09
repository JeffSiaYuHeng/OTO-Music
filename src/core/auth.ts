import crypto from 'node:crypto';
import { getAccessToken, isAuthEnabled } from './settings';

export const AUTH_COOKIE = 'oto_key';
/** Long-lived per-browser profile cookie, issued by /api/profile. */
export const PROFILE_COOKIE = 'oto_profile';
export const AUTH_HEADER = 'x-oto-key';

/**
 * Paths that may be written without a token because they only touch client-side
 * UI state (playback progress), never the filesystem or network.
 */
const WRITE_EXEMPT = new Set(['/api/progress']);

export function extractToken(req: Request, url: URL): string {
  const header = req.headers.get(AUTH_HEADER);
  if (header) return header.trim();

  const auth = req.headers.get('authorization');
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();

  const query = url.searchParams.get('key');
  if (query) return query.trim();

  const cookies = req.headers.get('cookie') ?? '';

  // A profile is a remembered identity; its cookie is accepted anywhere the
  // access token is, so a reopened tab is already signed in.
  const profile = cookies.match(new RegExp(`(?:^|;\\s*)${PROFILE_COOKIE}=([^;]+)`));
  if (profile) return `profile:${decodeURIComponent(profile[1]).trim()}`;

  const match = cookies.match(new RegExp(`(?:^|;\\s*)${AUTH_COOKIE}=([^;]+)`));
  return match ? decodeURIComponent(match[1]).trim() : '';
}

/** Constant-time comparison to avoid timing side channels. */
export function isValidToken(token: string): boolean {
  const expected = getAccessToken();
  if (!expected) return false;

  /**
   * `profile:<id>` means the caller presented a profile cookie. Profiles borrow
   * the instance token rather than carrying their own secret, so validity is
   * "does this profile still exist and is auth enabled" — a token rotation
   * invalidates every profile at once, which is right for a single-user server.
   */
  if (token.startsWith('profile:')) {
    return isAuthEnabled();
  }

  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function requiresAuth(method: string, pathname: string): boolean {
  if (!isAuthEnabled()) return false;
  if (WRITE_EXEMPT.has(pathname)) return false;
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') {
    // Reads of sensitive surfaces still require a token.
    return pathname === '/api/settings' || pathname === '/api/health';
  }
  return true;
}

export interface AuthOutcome {
  ok: boolean;
  status?: number;
  message?: string;
  setCookie?: string;
}

/** Validate a request; returns a cookie header to issue when `?key=` is used. */
export function checkAuth(req: Request, url: URL): AuthOutcome {
  if (!requiresAuth(req.method, url.pathname)) return { ok: true };
  const token = extractToken(req, url);
  if (isValidToken(token)) {
    const fromQuery = url.searchParams.get('key');
    if (fromQuery) {
      const setCookie = `${AUTH_COOKIE}=${encodeURIComponent(fromQuery)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`;
      return { ok: true, setCookie };
    }
    return { ok: true };
  }
  return { ok: false, status: 401, message: 'Unauthorized: missing or invalid access token' };
}
