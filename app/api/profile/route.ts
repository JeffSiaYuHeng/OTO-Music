import { NextResponse } from 'next/server';
import {
  buildProfileCookie,
  clearAuthCookies,
  extractCookie,
  PROFILE_COOKIE,
  resolveSessionFromCookieHeader,
} from '@/src/core/auth';
import {
  createProfile,
  deleteProfile,
  deleteProfilesForUser,
  getProfile,
  isTokenValid,
  touchProfile,
} from '@/src/core/profile';
import { isAuthEnabled } from '@/src/core/settings';
import {
  authenticateUser,
  checkLoginRateLimit,
  clearLoginFailures,
  clientIp,
  DEFAULT_ADMIN_ID,
  getAdminUserSync,
  getUserByIdSync,
  recordLoginFailure,
  toPublicUser,
  updateUser,
  verifyPassword,
} from '@/src/core/users';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/profile — report current session state (never leaks other users or secrets).
 */
export async function GET(req: Request): Promise<Response> {
  const authRequired = isAuthEnabled();
  const cookies = req.headers.get('cookie') ?? '';
  const profileId = extractCookie(cookies, PROFILE_COOKIE);

  if (profileId) {
    const profile = await getProfile(profileId);
    if (profile) {
      const user = getUserByIdSync(profile.userId);
      if (user) {
        void touchProfile(profileId).catch(() => {});
        return NextResponse.json({
          ok: true,
          data: {
            authRequired,
            signedIn: true,
            profile,
            user: toPublicUser(user),
          },
        });
      }
    }
  }

  // Also honour legacy admin cookie (oto_key) if present
  const resolved = resolveSessionFromCookieHeader(cookies);
  if (resolved.user) {
    return NextResponse.json({
      ok: true,
      data: {
        authRequired,
        signedIn: true,
        profile: null,
        user: toPublicUser(resolved.user),
      },
    });
  }

  if (!authRequired) {
    const admin = getAdminUserSync();
    return NextResponse.json({
      ok: true,
      data: {
        authRequired: false,
        signedIn: true,
        profile: null,
        user: toPublicUser(admin),
      },
    });
  }

  return NextResponse.json({
    ok: true,
    data: { authRequired: true, signedIn: false, profile: null, user: null },
  });
}

/**
 * POST /api/profile — sign in with { username, password } OR { token } (admin).
 */
export async function POST(req: Request): Promise<Response> {
  const ip = clientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many failed attempts. Try again in ${limit.retryAfterSec}s.` },
      { status: 429 },
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    password?: string;
    token?: string;
    name?: string;
    platform?: string;
  };

  let user = null;

  if (typeof body.username === 'string' && body.username.trim()) {
    const password = typeof body.password === 'string' ? body.password : '';
    user = authenticateUser(body.username, password);
    if (!user) {
      recordLoginFailure(ip);
      return NextResponse.json({ ok: false, error: 'Invalid username or password' }, { status: 401 });
    }
  } else if (typeof body.token === 'string' && body.token.trim()) {
    if (isAuthEnabled() && !isTokenValid(body.token.trim())) {
      recordLoginFailure(ip);
      return NextResponse.json({ ok: false, error: 'Invalid access token' }, { status: 401 });
    }
    user = getAdminUserSync();
  } else if (!isAuthEnabled()) {
    user = getAdminUserSync();
  } else {
    return NextResponse.json({ ok: false, error: 'Username and password (or access token) required' }, { status: 400 });
  }

  clearLoginFailures(ip);

  const profile = await createProfile({
    userId: user.id,
    name: body.name || 'This device',
    platform: body.platform || 'web',
  });

  const res = NextResponse.json({
    ok: true,
    data: {
      signedIn: true,
      profile,
      user: toPublicUser(user),
    },
  });
  res.headers.append('set-cookie', buildProfileCookie(profile.id, req));
  return res;
}

/**
 * PATCH /api/profile — update current browser name, or update own account displayName/username/password.
 */
export async function PATCH(req: Request): Promise<Response> {
  const cookies = req.headers.get('cookie') ?? '';
  const resolved = resolveSessionFromCookieHeader(cookies);
  if (!resolved.user) {
    return NextResponse.json({ ok: false, error: 'Not signed in' }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    name?: string;
    lastDeviceId?: string;
    displayName?: string;
    username?: string;
    currentPassword?: string;
    newPassword?: string;
  };

  let updatedProfile = resolved.profileId ? await getProfile(resolved.profileId) : null;
  if (resolved.profileId && (body.name !== undefined || body.lastDeviceId !== undefined)) {
    updatedProfile = await touchProfile(resolved.profileId, {
      ...(typeof body.name === 'string' && body.name.trim() ? { name: body.name.trim().slice(0, 40) } : {}),
      ...(typeof body.lastDeviceId === 'string' ? { lastDeviceId: body.lastDeviceId } : {}),
    });
  }

  let updatedUser = resolved.user;
  const wantsAccountChange =
    body.displayName !== undefined || body.username !== undefined || body.newPassword !== undefined;

  if (wantsAccountChange) {
    try {
      if (body.newPassword !== undefined) {
        // Require currentPassword when the account already has a password and the user isn't via admin token
        if (updatedUser.passwordHash && !resolved.viaToken) {
          if (!body.currentPassword || !verifyPassword(body.currentPassword, updatedUser.passwordHash)) {
            return NextResponse.json({ ok: false, error: 'Current password is incorrect' }, { status: 400 });
          }
        }
      }

      updatedUser = updateUser(updatedUser.id, {
        ...(body.displayName !== undefined ? { displayName: body.displayName } : {}),
        ...(body.username !== undefined ? { username: body.username } : {}),
        ...(body.newPassword !== undefined ? { password: body.newPassword } : {}),
      });

      if (body.newPassword !== undefined) {
        // Sign out other browsers on password change
        await deleteProfilesForUser(updatedUser.id, resolved.profileId);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return NextResponse.json({ ok: false, error: message }, { status: 400 });
    }
  }

  return NextResponse.json({
    ok: true,
    data: {
      profile: updatedProfile,
      user: toPublicUser(updatedUser),
    },
  });
}

/** DELETE /api/profile — sign out of this browser and clear auth cookies. */
export async function DELETE(req: Request): Promise<Response> {
  const cookies = req.headers.get('cookie') ?? '';
  const profileId = extractCookie(cookies, PROFILE_COOKIE);
  if (profileId) await deleteProfile(profileId);

  const res = NextResponse.json({ ok: true, data: { signedIn: false } });
  for (const cookie of clearAuthCookies(req)) {
    res.headers.append('set-cookie', cookie);
  }
  return res;
}
