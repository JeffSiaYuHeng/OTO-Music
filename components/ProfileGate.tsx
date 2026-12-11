'use client';

import { useCallback, useEffect, useState } from 'react';
import { setAccessKey } from '@/lib/client';

interface ProfileState {
  authRequired: boolean;
  signedIn: boolean;
  profile: { id: string; name: string; platform: string } | null;
  user: { id: string; username: string; displayName: string; role: 'admin' | 'member'; hasPassword: boolean } | null;
}

interface InviteDetails {
  valid: boolean;
  kind: 'create' | 'reset';
  username: string;
  displayName: string;
  expiresAt: number;
}

function detectClientInfo(): { name: string; platform: string } {
  if (typeof navigator === 'undefined') return { name: 'Web browser', platform: 'web' };
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return { name: 'iPhone', platform: 'ios' };
  if (/iPad/i.test(ua)) return { name: 'iPad', platform: 'ios' };
  if (/Android/i.test(ua)) return { name: 'Android', platform: 'android' };
  if (/Mac/i.test(ua)) return { name: 'Mac', platform: 'macos' };
  if (/Windows/i.test(ua)) return { name: 'Windows PC', platform: 'windows' };
  if (/Linux/i.test(ua)) return { name: 'Linux', platform: 'linux' };
  return { name: navigator.platform || 'Web browser', platform: 'web' };
}

export default function ProfileGate({
  initialKey,
  initialInvite,
  authRequired = true,
  initialSignedIn,
  children,
}: {
  initialKey?: string;
  initialInvite?: string;
  authRequired?: boolean;
  initialSignedIn?: boolean;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<ProfileState | null>(() => {
    // Fast SSR path: server already validated the session cookie, so render the
    // app immediately without a blocking client-side /api/profile waterfall.
    if (initialSignedIn && !initialInvite && !initialKey) {
      return { authRequired, signedIn: true, profile: null, user: null };
    }
    if (typeof window !== 'undefined' && !initialInvite && !initialKey) {
      try {
        if (!navigator.onLine && window.localStorage.getItem('oto.cachedAuthOk') === '1') {
          return { authRequired, signedIn: true, profile: null, user: null };
        }
      } catch {}
    }
    return null;
  });
  const [inviteToken, setInviteToken] = useState(initialInvite ?? '');
  const [inviteInfo, setInviteInfo] = useState<InviteDetails | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [inviteLoading, setInviteLoading] = useState(Boolean(initialInvite));

  // Invite setup fields
  const [setupUsername, setSetupUsername] = useState('');
  const [setupDisplayName, setSetupDisplayName] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  // Standard sign-in fields
  const [mode, setMode] = useState<'password' | 'token'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!initialSignedIn) return;
    try {
      window.localStorage.setItem('oto.cachedAuthOk', '1');
    } catch {}
  }, [initialSignedIn]);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/profile', { cache: 'no-store', credentials: 'same-origin' });
      const payload = await res.json();
      if (payload?.data) {
        const nextState = payload.data as ProfileState;
        try {
          if (nextState.signedIn) window.localStorage.setItem('oto.cachedAuthOk', '1');
          else window.localStorage.removeItem('oto.cachedAuthOk');
        } catch {}
        setState(nextState);
      } else {
        setState({ authRequired: true, signedIn: false, profile: null, user: null });
      }
    } catch {
      // Network error / Airplane Mode: preserve previously authenticated session
      // so offline PWA playback is never blocked by a login screen.
      let cachedOk = false;
      try {
        cachedOk = window.localStorage.getItem('oto.cachedAuthOk') === '1';
      } catch {}
      setState((prev) =>
        prev?.signedIn || cachedOk
          ? { authRequired: true, signedIn: true, profile: prev?.profile ?? null, user: prev?.user ?? null }
          : { authRequired: true, signedIn: false, profile: null, user: null },
      );
    }
  }, []);

  useEffect(() => {
    const run = async () => {
      // Handle one-time invite link first
      if (inviteToken) {
        setInviteLoading(true);
        try {
          const res = await fetch(`/api/invite?token=${encodeURIComponent(inviteToken)}`, { cache: 'no-store' });
          const payload = await res.json();
          if (res.ok && payload?.ok && payload?.data?.valid) {
            const info = payload.data as InviteDetails;
            setInviteInfo(info);
            setSetupUsername(info.username);
            setSetupDisplayName(info.displayName);
          } else {
            setInviteError(payload?.error ?? 'This invite link is invalid or expired.');
          }
        } catch {
          setInviteError('Could not verify this invite link.');
        } finally {
          setInviteLoading(false);
        }
        await load();
        return;
      }

      if (initialKey) {
        try {
          const info = detectClientInfo();
          const res = await fetch('/api/profile', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ token: initialKey, ...info }),
          });
          if (res.ok) {
            setAccessKey('');
            const url = new URL(window.location.href);
            url.searchParams.delete('key');
            window.location.replace(url.pathname + url.search);
            return;
          }
        } catch {
          /* fall through to gate */
        }
      }
      // If SSR already authenticated this request, defer the heartbeat /api/profile
      // check until idle so initial paint, cover art, and audio are unblocked.
      if (initialSignedIn) {
        const timer = window.setTimeout(() => {
          void load();
        }, 2500);
        return () => window.clearTimeout(timer);
      }
      await load();
      return undefined;
    };
    let cleanup: (() => void) | undefined;
    void run().then((fn) => {
      cleanup = fn;
    });
    return () => cleanup?.();
  }, [initialKey, initialSignedIn, inviteToken, load]);

  async function completeInvite(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (setupPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const info = detectClientInfo();
      const res = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          token: inviteToken,
          username: setupUsername.trim(),
          displayName: setupDisplayName.trim(),
          password: setupPassword,
          ...info,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Setup failed');

      setAccessKey('');
      // Strip ?invite= from URL and reload into the user's fresh isolated library
      window.location.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed');
      setBusy(false);
    }
  }

  async function signIn(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const info = detectClientInfo();
      const body =
        mode === 'password'
          ? { username: username.trim(), password, ...info }
          : { token: token.trim(), ...info };

      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Sign-in failed');

      setAccessKey('');
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
      setBusy(false);
    }
  }

  function dismissInvite() {
    setInviteToken('');
    setInviteInfo(null);
    setInviteError('');
    setError('');
    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', url.pathname + url.search);
  }

  if (!state || inviteLoading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-base">
        <p className="t-footnote text-label-3">Loading…</p>
      </div>
    );
  }

  // First-time invite link onboarding screen (shown whenever an ?invite= URL is opened)
  if (inviteToken) {
    if (inviteError || !inviteInfo) {
      return (
        <div className="grid min-h-dvh place-items-center bg-base px-6">
          <div className="w-full max-w-sm rounded-[var(--r-xl)] border border-[var(--sep)] bg-surface p-6 text-center">
            <div className="mx-auto grid size-10 place-items-center rounded-[var(--r-md)] bg-[color-mix(in_srgb,var(--danger)_16%,transparent)] text-[var(--danger)] font-bold">!</div>
            <h1 className="t-title-2 mt-4 font-bold">Invite link unavailable</h1>
            <p className="t-subheadline mt-2 text-label-3">{inviteError || 'This invite link is invalid or expired.'}</p>
            <button
              type="button"
              onClick={dismissInvite}
              className="press t-body mt-5 w-full rounded-[var(--r-md)] bg-accent py-2.5 font-semibold text-on-accent"
            >
              Go to Sign In
            </button>
          </div>
        </div>
      );
    }

    const isReset = inviteInfo.kind === 'reset';
    return (
      <div className="grid min-h-dvh place-items-center bg-base px-6 py-8">
        <form onSubmit={(e) => void completeInvite(e)} className="w-full max-w-sm rounded-[var(--r-xl)] border border-[var(--sep)] bg-surface p-6">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-[var(--r-md)] bg-accent text-on-accent font-bold">♪</span>
            <div>
              <h1 className="t-title-2 font-bold leading-tight">
                {isReset ? 'Reset your password' : `Welcome, ${inviteInfo.displayName}`}
              </h1>
              <p className="t-caption text-label-3">
                {isReset
                  ? `Set a new password for @${inviteInfo.username}`
                  : 'Create your password to open your private OTO Music library'}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-3.5">
            {!isReset && (
              <>
                <label className="block">
                  <span className="t-caption mb-1.5 block text-label-2">Display name</span>
                  <input
                    value={setupDisplayName}
                    onChange={(e) => setSetupDisplayName(e.target.value)}
                    type="text"
                    maxLength={40}
                    className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none focus:border-[var(--tint)]"
                  />
                </label>

                <label className="block">
                  <span className="t-caption mb-1.5 block text-label-2">Username (for future sign-ins)</span>
                  <input
                    value={setupUsername}
                    onChange={(e) => setSetupUsername(e.target.value)}
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={32}
                    className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none focus:border-[var(--tint)]"
                  />
                </label>
              </>
            )}

            <label className="block">
              <span className="t-caption mb-1.5 block text-label-2">Choose your password</span>
              <input
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                type="password"
                autoComplete="new-password"
                placeholder="At least 6 characters"
                className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
              />
            </label>

            <label className="block">
              <span className="t-caption mb-1.5 block text-label-2">Confirm password</span>
              <input
                value={setupConfirm}
                onChange={(e) => setSetupConfirm(e.target.value)}
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter your password"
                className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
              />
            </label>
          </div>

          {error && (
            <p role="alert" className="t-caption mt-3 text-[var(--danger)]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || setupPassword.length < 6 || !setupConfirm || (!isReset && !setupUsername.trim())}
            className="press t-body mt-5 w-full rounded-[var(--r-md)] bg-accent py-2.5 font-semibold text-on-accent disabled:opacity-40"
          >
            {busy ? 'Setting up…' : isReset ? 'Update password & sign in' : 'Set password & enter library'}
          </button>

          <p className="t-caption-2 mt-3 text-center text-label-3">
            This setup link works once and signs this device in automatically.
          </p>
        </form>
      </div>
    );
  }

  if (!state.signedIn) {
    const canSubmit = mode === 'password' ? Boolean(username.trim() && password) : Boolean(token.trim());
    return (
      <div className="grid min-h-dvh place-items-center bg-base px-6">
        <form onSubmit={(e) => void signIn(e)} className="w-full max-w-sm rounded-[var(--r-xl)] border border-[var(--sep)] bg-surface p-6">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-[var(--r-md)] bg-accent text-on-accent font-bold">♪</span>
            <div>
              <h1 className="t-title-2 font-bold leading-tight">OTO Music</h1>
              <p className="t-caption text-label-3">Private music library</p>
            </div>
          </div>

          {mode === 'password' ? (
            <div className="mt-6 space-y-3.5">
              <label className="block">
                <span className="t-caption mb-1.5 block text-label-2">Username</span>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Enter your username"
                  className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
                />
              </label>

              <label className="block">
                <span className="t-caption mb-1.5 block text-label-2">Password</span>
                <input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  type="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
                />
              </label>
            </div>
          ) : (
            <div className="mt-6">
              <label className="block">
                <span className="t-caption mb-1.5 block text-label-2">Admin access token</span>
                <input
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  type="password"
                  autoComplete="off"
                  placeholder="Paste token from .settings.json"
                  className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
                />
              </label>
            </div>
          )}

          {error && (
            <p role="alert" className="t-caption mt-3 text-[var(--danger)]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !canSubmit}
            className="press t-body mt-5 w-full rounded-[var(--r-md)] bg-accent py-2.5 font-semibold text-on-accent disabled:opacity-40"
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'password' ? 'token' : 'password');
              setError('');
            }}
            className="mt-4 block w-full text-center t-caption text-label-3 hover:text-label-2 transition-colors"
          >
            {mode === 'password' ? 'Admin? Sign in with access token' : 'Back to username & password'}
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
