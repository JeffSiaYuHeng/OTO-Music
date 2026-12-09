'use client';

import { useCallback, useEffect, useState } from 'react';
import { setAccessKey } from '@/lib/client';

interface ProfileState {
  authRequired: boolean;
  signedIn: boolean;
  profile: { id: string; name: string; platform: string } | null;
}

/**
 * Sign-in gate.
 *
 * Before this existed, the token lived only in sessionStorage: close the tab and
 * you were signed out, and any plain `fetch` arrived without credentials. A
 * profile is a long-lived HttpOnly cookie, so a reload, a new tab, and every
 * background request are authenticated without the token appearing in a URL.
 */
export default function ProfileGate({ initialKey, children }: { initialKey?: string; children: React.ReactNode }) {
  const [state, setState] = useState<ProfileState | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/profile', { cache: 'no-store' });
      const payload = await res.json();
      if (payload?.data) setState(payload.data as ProfileState);
      else setState({ authRequired: true, signedIn: false, profile: null });
    } catch {
      setState({ authRequired: true, signedIn: false, profile: null });
    }
  }, []);

  // A `?key=` link carries the token: exchange it for a profile cookie so the
  // user never has to see or paste anything.
  useEffect(() => {
    const run = async () => {
      if (initialKey) {
        try {
          await fetch('/api/profile', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              token: initialKey,
              name: typeof navigator !== 'undefined' ? navigator.platform || 'This device' : 'This device',
              platform: 'web',
            }),
          });
          setAccessKey(initialKey);
          // Strip the token from the address bar; it is now a cookie.
          const url = new URL(window.location.href);
          url.searchParams.delete('key');
          window.history.replaceState({}, '', url.pathname + url.search);
        } catch {
          /* fall through to the gate */
        }
      }
      await load();
    };
    void run();
  }, [initialKey, load]);

  async function signIn() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/profile', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token,
          name: typeof navigator !== 'undefined' ? navigator.platform || 'This device' : 'This device',
          platform: 'web',
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Sign-in failed');
      setAccessKey(token);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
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
    return (
      <div className="grid min-h-dvh place-items-center bg-base px-6">
        <div className="w-full max-w-sm">
          <h1 className="t-title-1 font-bold">OTO Music</h1>
          <p className="t-subheadline mt-1 text-label-3">Enter the access token to sign in on this device.</p>

          <label className="mt-6 block">
            <span className="t-caption mb-1.5 block text-label-2">Access token</span>
            <input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && token.trim()) void signIn();
              }}
              type="password"
              autoComplete="current-password"
              placeholder="Paste the token from .settings.json"
              className="t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
            />
          </label>

          {error && (
            <p role="alert" className="t-caption mt-2 text-[var(--danger)]">
              {error}
            </p>
          )}

          <button
            onClick={() => void signIn()}
            disabled={busy || !token.trim()}
            className="press t-body mt-4 w-full rounded-[var(--r-md)] bg-accent py-2.5 font-semibold text-on-accent disabled:opacity-40"
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <p className="t-caption mt-4 text-label-3">
            This device will stay signed in. The token is stored as a secure cookie, never in the URL.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
