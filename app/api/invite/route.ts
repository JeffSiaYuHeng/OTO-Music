import { NextResponse } from 'next/server';
import { buildProfileCookie } from '@/src/core/auth';
import { consumeInvite, getInviteByToken } from '@/src/core/invites';
import { createProfile, deleteProfilesForUser } from '@/src/core/profile';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  clientIp,
  createUser,
  getUserByIdSync,
  recordLoginFailure,
  toPublicUser,
  updateUser,
} from '@/src/core/users';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/invite?token=... — validate a one-time setup/reset invite link. */
export async function GET(req: Request): Promise<Response> {
  const ip = clientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many attempts. Try again in ${limit.retryAfterSec}s.` },
      { status: 429 },
    );
  }

  const url = new URL(req.url);
  const token = (url.searchParams.get('token') ?? '').trim();
  const invite = getInviteByToken(token);
  if (!invite) {
    recordLoginFailure(ip);
    return NextResponse.json(
      { ok: false, error: 'This invite link is invalid, expired, or has already been used.' },
      { status: 404 },
    );
  }

  return NextResponse.json({
    ok: true,
    data: {
      valid: true,
      kind: invite.kind,
      username: invite.username,
      displayName: invite.displayName,
      expiresAt: invite.expiresAt,
    },
  });
}

/**
 * POST /api/invite — complete first-time password setup (or password reset),
 * burn the one-time token, and sign the user in immediately.
 */
export async function POST(req: Request): Promise<Response> {
  const ip = clientIp(req);
  const limit = checkLoginRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { ok: false, error: `Too many attempts. Try again in ${limit.retryAfterSec}s.` },
      { status: 429 },
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    token?: string;
    username?: string;
    displayName?: string;
    password?: string;
    name?: string;
    platform?: string;
  };

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const invite = getInviteByToken(token);
  if (!invite) {
    recordLoginFailure(ip);
    return NextResponse.json(
      { ok: false, error: 'This invite link is invalid, expired, or has already been used.' },
      { status: 404 },
    );
  }

  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 6) {
    return NextResponse.json({ ok: false, error: 'Password must be at least 6 characters.' }, { status: 400 });
  }

  try {
    let user;
    if (invite.kind === 'create') {
      user = await createUser({
        username: (typeof body.username === 'string' && body.username.trim()) || invite.username,
        displayName: (typeof body.displayName === 'string' && body.displayName.trim()) || invite.displayName,
        password,
        role: 'member',
      });
    } else {
      if (!invite.targetUserId || !getUserByIdSync(invite.targetUserId)) {
        consumeInvite(token);
        return NextResponse.json({ ok: false, error: 'Target account no longer exists.' }, { status: 404 });
      }
      user = updateUser(invite.targetUserId, { password });
      await deleteProfilesForUser(user.id);
    }

    // Burn the invite immediately so it can never be reused.
    consumeInvite(token);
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
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not complete setup';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
