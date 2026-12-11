'use client';

import { useCallback, useEffect, useState } from 'react';
import { setAccessKey } from '@/lib/client';

interface ProfileState {
  authRequired: boolean;
  signedIn: boolean;
  profile: { id: string; name: string; platform: string } | null;
  user: { id: string; username: string; displayName: string; role: 'admin' | 'member'; hasPassword: boolean } | null;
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

export default function ProfileGate({ initialKey, children }: { initialKey?: string; children: React.ReactNode }) {
  const [state, setState] = useState<ProfileState | null>(null);
  const [mode, setMode] = useState<'password' | 'token'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/profile', { cache: 'no-store', credentials: 'same-origin' });
      const payload = await res.json();
      if (payload?.data) setState(payload.data as ProfileState);
      else setState({ authRequired: true, signedIn: false, profile: null, user: null });
    } catch {
      setState({ authRequired: true, signedIn: false, profile: null, user: null });
    }
  }, []);

  useEffect(() => {
    const run = async () => {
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
            // Clear localStorage key so cookie is the sole session credential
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
      await load();
    };
    void run();
  }, [initialKey, load]);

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

      // Always clear any stale access key in localStorage so cookie governs identity
      setAccessKey('');
      // Full reload so SSR renders this exact user's isolated library & playlists
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
      setBusy(false);
    }
  }

  if (!state) {
    return (
      <div className="grid min-h-dvh place-items-center bg-base">
        <p className="t-footnote text-label-3">Loading…</p>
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
