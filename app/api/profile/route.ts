import { NextResponse } from 'next/server';
import { withAuth, jsonOk, jsonError } from '@/src/core/api';
import { PROFILE_COOKIE, checkAuth } from '@/src/core/auth';
import { createProfile, listProfiles, getProfile, touchProfile, deleteProfile, isTokenValid } from '@/src/core/profile';
import { isAuthEnabled } from '@/src/core/settings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Who is signed in, or whether sign-in is needed at all. */
export const GET = withAuth(async ({ req }) => {
  const cookie = req.headers.get('cookie') ?? '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${PROFILE_COOKIE}=([^;]+)`));
  const id = match ? decodeURIComponent(match[1]) : '';
  const profile = id ? await getProfile(id) : null;

  return jsonOk({
    authRequired: isAuthEnabled(),
    signedIn: Boolean(profile) || !isAuthEnabled(),
    profile: profile
      ? { id: profile.id, name: profile.name, platform: profile.platform, createdAt: profile.createdAt }
      : null,
  });
});

/**
 * POST { name?, platform?, token? }
 *
 * Sign in and remember this browser. Passing `token` creates a profile from the
 * raw access token; omitting it creates one when auth is disabled (a local-only
 * install should not demand a token).
 *
 * The response sets a long-lived HttpOnly cookie so a reload, a new tab, and a
 * plain `fetch` are all authenticated — the previous sessionStorage-only token
 * survived neither.
 */
export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as { name?: string; platform?: string; token?: string } | null;

  if (isAuthEnabled()) {
    const supplied = (body?.token ?? '').trim();
    if (!supplied) return jsonError('token is required', 401);
    if (!isTokenValid(supplied)) return jsonError('invalid token', 401);
  }

  const profile = await createProfile({ name: body?.name, platform: body?.platform });
  const res = NextResponse.json({ ok: true, data: { profile: { id: profile.id, name: profile.name } } });
  res.headers.append(
    'set-cookie',
    `${PROFILE_COOKIE}=${encodeURIComponent(profile.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`,
  );
  return res;
}

/** PATCH { name } — rename this profile. */
export const PATCH = withAuth(async ({ req }) => {
  const body = (await req.json().catch(() => ({}))) as { name?: string } | null;
  const cookie = req.headers.get('cookie') ?? '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${PROFILE_COOKIE}=([^;]+)`));
  const id = match ? decodeURIComponent(match[1]) : '';
  if (!id) return jsonError('no profile cookie', 400);
  const updated = await touchProfile(id, { name: body?.name });
  if (!updated) return jsonError('unknown profile', 404);
  return jsonOk({ profile: { id: updated.id, name: updated.name } });
});

/** DELETE — sign out of this browser. */
export const DELETE = withAuth(async ({ req }) => {
  const cookie = req.headers.get('cookie') ?? '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${PROFILE_COOKIE}=([^;]+)`));
  const id = match ? decodeURIComponent(match[1]) : '';
  if (id) await deleteProfile(id);

  const res = NextResponse.json({ ok: true, data: { signedOut: true } });
  res.headers.append('set-cookie', `${PROFILE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return res;
});
