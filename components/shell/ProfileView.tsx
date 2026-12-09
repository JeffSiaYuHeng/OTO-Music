'use client';

import { useCallback, useEffect, useState } from 'react';

interface Profile {
  id: string;
  name: string;
  platform: string;
  createdAt: number;
  lastSeenAt?: number;
}

interface Device {
  id: string;
  name: string;
  platform: string;
  online: boolean;
  lastSeen: number;
}

const PLATFORM_ICON: Record<string, string> = {
  ios: '📱',
  android: '📱',
  macos: '💻',
  windows: '💻',
  linux: '💻',
  web: '🌐',
};

function ago(ms: number): string {
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/**
 * Account page.
 *
 * Without this, the profile existed only as a cookie: there was no way to see
 * which devices were signed in, rename this one, or sign out. A credential the
 * user cannot inspect or revoke is a design failure, not a feature.
 */
export default function ProfileView() {
  const [me, setMe] = useState<Profile | null>(null);
  const [authRequired, setAuthRequired] = useState(true);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [meRes, listRes, devRes] = await Promise.all([
        fetch('/api/profile', { cache: 'no-store', credentials: 'same-origin' }),
        fetch('/api/profile/list', { cache: 'no-store', credentials: 'same-origin' }),
        fetch('/api/player/devices', { cache: 'no-store', credentials: 'same-origin' }),
      ]);

      const meData = (await meRes.json())?.data;
      setMe(meData?.profile ?? null);
      setAuthRequired(Boolean(meData?.authRequired));
      setDraftName(meData?.profile?.name ?? '');

      const listData = (await listRes.json())?.data;
      setProfiles(listData?.profiles ?? []);

      const devData = (await devRes.json())?.data;
      setDevices(devData?.devices ?? []);
      setActiveDeviceId(devData?.activeId ?? null);
    } catch {
      setError('Could not load your account.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function rename() {
    const name = draftName.trim();
    if (!name || !me) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ name }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Rename failed');
      setMessage('Device renamed.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rename failed');
    } finally {
      setSaving(false);
    }
  }

  async function revoke(id: string) {
    setError('');
    setMessage('');
    try {
      await fetch(`/api/profile/list?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      setMessage('Device signed out.');
      await load();
    } catch {
      setError('Could not revoke that device.');
    }
  }

  async function signOut() {
    await fetch('/api/profile', { method: 'DELETE', credentials: 'same-origin' });
    window.location.reload();
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Account">
      <header
        className="shrink-0 border-b border-[var(--sep)] px-4 pb-3 md:px-6"
        style={{ paddingTop: 'max(var(--space-4), env(safe-area-inset-top))' }}
      >
        <h1 className="t-title-1 font-bold">Account</h1>
        <p className="t-caption mt-0.5 text-label-3">
          {authRequired ? 'Signed in on this device' : 'Authentication is disabled on this server'}
        </p>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-4 py-4 pb-32 md:px-6">
        {/* This device */}
        <div className="rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
          <h2 className="t-title-3 font-semibold">This device</h2>
          {me ? (
            <>
              <p className="t-caption mt-1 text-label-3">
                <span aria-hidden>{PLATFORM_ICON[me.platform] ?? '🌐'} </span>
                {me.platform} · joined {ago(me.createdAt)}
              </p>

              <label className="mt-4 block">
                <span className="t-caption mb-1.5 block text-label-2">Device name</span>
                <div className="flex gap-2">
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void rename();
                    }}
                    maxLength={40}
                    className="t-subheadline min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                  />
                  <button
                    onClick={() => void rename()}
                    disabled={saving || !draftName.trim() || draftName.trim() === me.name}
                    className="press t-caption shrink-0 rounded-[var(--r-sm)] bg-accent px-3 py-2 font-semibold text-on-accent disabled:opacity-40"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </label>
            </>
          ) : (
            <p className="t-caption mt-2 text-label-3">Not signed in on this browser.</p>
          )}
        </div>

        {/* Playback output */}
        <div className="mt-4 rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
          <h2 className="t-title-3 font-semibold">Playback output</h2>
          {devices.length === 0 ? (
            <p className="t-caption mt-2 text-label-3">No other devices are connected.</p>
          ) : (
            <ul className="mt-2 space-y-1" role="list">
              {devices.map((device) => {
                const isActive = device.id === activeDeviceId;
                return (
                  <li
                    key={device.id}
                    className="flex items-center gap-2 rounded-[var(--r-sm)] px-2 py-1.5"
                  >
                    <span aria-hidden>{PLATFORM_ICON[device.platform] ?? '🌐'}</span>
                    <span className="t-subheadline min-w-0 flex-1 truncate">{device.name}</span>
                    <span className={`t-caption-2 shrink-0 ${isActive ? 'text-accent-text' : 'text-label-3'}`}>
                      {isActive ? 'Playing' : ago(device.lastSeen)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Signed-in browsers */}
        <div className="mt-4 rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
          <h2 className="t-title-3 font-semibold">Signed-in browsers</h2>
          <p className="t-caption mt-1 text-label-3">
            Each browser holds a long-lived session. Revoking one signs it out.
          </p>
          {profiles.length === 0 ? (
            <p className="t-caption mt-2 text-label-3">None.</p>
          ) : (
            <ul className="mt-2 space-y-1" role="list">
              {profiles.map((profile) => {
                const isMe = me?.id === profile.id;
                return (
                  <li
                    key={profile.id}
                    className="flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--sep)] px-2.5 py-2"
                  >
                    <span aria-hidden>{PLATFORM_ICON[profile.platform] ?? '🌐'}</span>
                    <div className="min-w-0 flex-1">
                      <p className="t-subheadline truncate">
                        {profile.name}
                        {isMe && <span className="text-label-3"> · this one</span>}
                      </p>
                      <p className="t-caption text-label-3">
                        joined {ago(profile.createdAt)}
                        {profile.lastSeenAt ? ` · seen ${ago(profile.lastSeenAt)}` : ''}
                      </p>
                    </div>
                    {!isMe && (
                      <button
                        onClick={() => void revoke(profile.id)}
                        className="press t-caption shrink-0 rounded-[var(--r-xs)] px-2 py-1 text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
                      >
                        Revoke
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {message && <p className="t-caption mt-3 text-[var(--success)]">{message}</p>}
        {error && (
          <p role="alert" className="t-caption mt-3 text-[var(--danger)]">
            {error}
          </p>
        )}

        {authRequired && me && (
          <button
            onClick={() => void signOut()}
            className="press t-body mt-6 w-full rounded-[var(--r-md)] border border-[color-mix(in_srgb,var(--danger)_45%,transparent)] py-2.5 font-semibold text-[var(--danger)]"
          >
            Sign out of this device
          </button>
        )}
      </div>
    </section>
  );
}
