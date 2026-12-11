import crypto from 'node:crypto';
import { getAccessToken, isAuthEnabled } from './settings';
import { getProfileSync } from './profile';
import { getAdminUserSync, getUserByIdSync, type UserAccount } from './users';

export const AUTH_COOKIE = 'oto_key';
/** Long-lived per-browser session cookie, issued by /api/profile. */
export const PROFILE_COOKIE = 'oto_profile';
export const AUTH_HEADER = 'x-oto-key';

const PUBLIC_PATHS = new Set(['/api/health', '/api/profile', '/api/invite']);

export function isHttpsRequest(req: Request, url?: URL): boolean {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim().toLowerCase() === 'https';
  if (url) return url.protocol === 'https:';
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildProfileCookie(profileId: string, req: Request, maxAge = 60 * 60 * 24 * 365): string {
  const secure = isHttpsRequest(req) ? '; Secure' : '';
  return `${PROFILE_COOKIE}=${encodeURIComponent(profileId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearAuthCookies(req: Request): string[] {
  const secure = isHttpsRequest(req) ? '; Secure' : '';
  return [
    `${PROFILE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
    `${AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  ];
}

export function extractCookie(cookieHeader: string, name: string): string {
  if (!cookieHeader) return '';
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? decodeURIComponent(match[1]).trim() : '';
}

export function extractToken(req: Request, url: URL): string {
  const header = req.headers.get(AUTH_HEADER);
  if (header) return header.trim();

  const auth = req.headers.get('authorization');
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();

  const query = url.searchParams.get('key');
  if (query) return query.trim();

  const cookies = req.headers.get('cookie') ?? '';
  const profile = extractCookie(cookies, PROFILE_COOKIE);
  if (profile) return `profile:${profile}`;

  return extractCookie(cookies, AUTH_COOKIE);
}

function timingSafeEquals(aStr: string, bStr: string): boolean {
  if (!aStr || !bStr) return false;
  const a = Buffer.from(aStr);
  const b = Buffer.from(bStr);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Verify either an admin access token or a real stored profile:<id> credential. */
export function isValidToken(token: string): boolean {
  if (!token) return false;
  if (token.startsWith('profile:')) {
    const profileId = token.slice('profile:'.length);
    const profile = getProfileSync(profileId);
    if (!profile) return false;
    return Boolean(getUserByIdSync(profile.userId));
  }
  const expected = getAccessToken();
  return timingSafeEquals(token, expected);
}

export function requiresAuth(_method: string, pathname: string): boolean {
  if (!isAuthEnabled()) return false;
  if (PUBLIC_PATHS.has(pathname)) return false;
  return true;
}

export interface AuthResult {
  ok: boolean;
  authenticated?: boolean;
  status?: number;
  message?: string;
  user?: UserAccount;
  profileId?: string;
  viaToken?: boolean;
  setCookie?: string;
}

/**
 * Resolve the authenticated user from cookies, headers, or `?key=`.
 * Also used by SSR (page.tsx) and streaming routes (/api/media, /api/player/events).
 */
export function resolveSessionFromCookieHeader(cookieHeader: string, queryKey = ''): {
  user: UserAccount | null;
  profileId?: string;
  viaToken?: boolean;
} {
  // 1. Explicit admin token via ?key=
  if (queryKey && timingSafeEquals(queryKey, getAccessToken())) {
    return { user: getAdminUserSync(), viaToken: true };
  }

  // 2. Server-verified profile session cookie
  const profileId = extractCookie(cookieHeader, PROFILE_COOKIE);
  if (profileId) {
    const profile = getProfileSync(profileId);
    if (profile) {
      const user = getUserByIdSync(profile.userId);
      if (user) return { user, profileId };
    }
  }

  // 3. Legacy admin cookie (oto_key)
  const legacyKey = extractCookie(cookieHeader, AUTH_COOKIE);
  if (legacyKey && timingSafeEquals(legacyKey, getAccessToken())) {
    return { user: getAdminUserSync(), viaToken: true };
  }

  return { user: null };
}

export function checkAuth(req: Request, url: URL): AuthResult {
  // Check explicit header / bearer / query token first
  const headerToken =
    req.headers.get(AUTH_HEADER)?.trim() ||
    (req.headers.get('authorization') && /^Bearer\s+/i.test(req.headers.get('authorization')!)
      ? req.headers.get('authorization')!.replace(/^Bearer\s+/i, '').trim()
      : '') ||
    url.searchParams.get('key')?.trim() ||
    '';

  if (headerToken && timingSafeEquals(headerToken, getAccessToken())) {
    const secure = isHttpsRequest(req, url) ? '; Secure' : '';
    const setCookie = url.searchParams.get('key')
      ? `${AUTH_COOKIE}=${encodeURIComponent(headerToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`
      : undefined;
    return { ok: true, authenticated: true, user: getAdminUserSync(), viaToken: true, setCookie };
  }

  // Check session cookies
  const cookies = req.headers.get('cookie') ?? '';
  const session = resolveSessionFromCookieHeader(cookies);
  if (session.user) {
    return { ok: true, authenticated: true, user: session.user, profileId: session.profileId, viaToken: session.viaToken };
  }

  // When auth is disabled (dev/local open mode), fall back to primary admin user
  if (!requiresAuth(req.method, url.pathname)) {
    return { ok: true, authenticated: false, user: getAdminUserSync() };
  }

  return { ok: false, status: 401, message: 'Unauthorized' };
}
