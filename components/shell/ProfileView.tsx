'use client';

import { useCallback, useEffect, useState } from 'react';
import { setAccessKey } from '@/lib/client';

interface Profile {
  id: string;
  userId?: string;
  name: string;
  platform: string;
  createdAt: number;
  lastSeenAt?: number;
}

interface AccountUser {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'member';
  hasPassword: boolean;
  createdAt: number;
  songCount?: number;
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

export default function ProfileView() {
  const [me, setMe] = useState<Profile | null>(null);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [authRequired, setAuthRequired] = useState(true);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [familyUsers, setFamilyUsers] = useState<AccountUser[]>([]);

  // Device rename
  const [draftName, setDraftName] = useState('');
  const [savingDevice, setSavingDevice] = useState(false);

  // Own account edit / password
  const [acctUsername, setAcctUsername] = useState('');
  const [acctDisplayName, setAcctDisplayName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);

  // Admin: create family member
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [creatingMember, setCreatingMember] = useState(false);
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');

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
      const u: AccountUser | null = meData?.user ?? null;
      setUser(u);
      setAuthRequired(Boolean(meData?.authRequired));
      setDraftName(meData?.profile?.name ?? '');
      if (u) {
        setAcctUsername(u.username);
        setAcctDisplayName(u.displayName);
      }

      const listData = (await listRes.json())?.data;
      setProfiles(listData?.profiles ?? []);

      const devData = (await devRes.json())?.data;
      setDevices(devData?.devices ?? []);
      setActiveDeviceId(devData?.activeId ?? null);

      if (u?.role === 'admin') {
        const usersRes = await fetch('/api/users', { cache: 'no-store', credentials: 'same-origin' });
        const usersData = (await usersRes.json())?.data;
        setFamilyUsers(usersData?.users ?? []);
      } else {
        setFamilyUsers([]);
      }
    } catch {
      setError('Could not load your account.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function renameDevice() {
    const name = draftName.trim();
    if (!name || !me) return;
    setSavingDevice(true);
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
      setSavingDevice(false);
    }
  }

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSavingAccount(true);
    setError('');
    setMessage('');
    try {
      const body: Record<string, string> = {};
      if (acctDisplayName.trim() && acctDisplayName.trim() !== user.displayName) {
        body.displayName = acctDisplayName.trim();
      }
      if (acctUsername.trim() && acctUsername.trim().toLowerCase() !== user.username) {
        body.username = acctUsername.trim();
      }
      if (newPassword) {
        body.newPassword = newPassword;
        if (currentPassword) body.currentPassword = currentPassword;
      }
      if (Object.keys(body).length === 0) {
        setSavingAccount(false);
        return;
      }

      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Update failed');
      setCurrentPassword('');
      setNewPassword('');
      setMessage(body.newPassword ? 'Account & password updated.' : 'Account updated.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSavingAccount(false);
    }
  }

  async function createMember(e: React.FormEvent) {
    e.preventDefault();
    if (!newUsername.trim() || !newMemberPassword) return;
    setCreatingMember(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: newUsername.trim(),
          displayName: newDisplayName.trim() || newUsername.trim(),
          password: newMemberPassword,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Could not create account');
      setNewUsername('');
      setNewDisplayName('');
      setNewMemberPassword('');
      setMessage(`Created isolated account @${payload.data.user.username}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account');
    } finally {
      setCreatingMember(false);
    }
  }

  async function resetMemberPassword(id: string) {
    if (!resetPasswordVal) return;
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ id, password: resetPasswordVal }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Password reset failed');
      setResetTargetId(null);
      setResetPasswordVal('');
      setMessage(`Password updated for @${payload.data.user.username}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed');
    }
  }

  async function removeMember(u: AccountUser) {
    if (!window.confirm(`Remove account "${u.displayName}" (@${u.username})? Their audio files will be kept on disk unless manually deleted.`)) {
      return;
    }
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/users?id=${encodeURIComponent(u.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Remove failed');
      setMessage(`Removed @${u.username}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Remove failed');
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
    setAccessKey('');
    window.location.reload();
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Account">
      <header
        className="shrink-0 border-b border-[var(--sep)] px-4 pb-3 md:px-6"
        style={{ paddingTop: 'max(var(--space-4), env(safe-area-inset-top))' }}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="t-title-1 font-bold">{user ? user.displayName : 'Account'}</h1>
            <p className="t-caption mt-0.5 text-label-3">
              {user
                ? `@${user.username} · ${user.role === 'admin' ? 'Admin' : 'Member'} · Isolated library`
                : authRequired
                  ? 'Signed in on this device'
                  : 'Authentication is disabled on this server'}
            </p>
          </div>
          {user && (
            <span className="rounded-full bg-[color-mix(in_srgb,var(--tint)_16%,transparent)] px-2.5 py-1 t-caption-2 font-semibold text-accent-text">
              {user.role === 'admin' ? 'Admin' : 'Personal'}
            </span>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-4 py-4 pb-32 md:px-6">
        {message && <p className="t-caption mb-3 rounded-[var(--r-sm)] bg-[color-mix(in_srgb,var(--success)_12%,transparent)] px-3 py-2 text-[var(--success)]">{message}</p>}
        {error && (
          <p role="alert" className="t-caption mb-3 rounded-[var(--r-sm)] bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] px-3 py-2 text-[var(--danger)]">
            {error}
          </p>
        )}

        {/* Account credentials */}
        {user && (
          <form onSubmit={(e) => void saveAccount(e)} className="rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
            <h2 className="t-title-3 font-semibold">Login & Password</h2>
            {!user.hasPassword && (
              <p className="t-caption mt-1 text-[var(--warning)]">
                Set a username and password so you can sign in cleanly without the access token.
              </p>
            )}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="t-caption mb-1 block text-label-2">Display name</span>
                <input
                  value={acctDisplayName}
                  onChange={(e) => setAcctDisplayName(e.target.value)}
                  maxLength={40}
                  className="t-subheadline w-full rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
              </label>
              <label className="block">
                <span className="t-caption mb-1 block text-label-2">Username</span>
                <input
                  value={acctUsername}
                  onChange={(e) => setAcctUsername(e.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={32}
                  className="t-subheadline w-full rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
              </label>
              {user.hasPassword && (
                <label className="block">
                  <span className="t-caption mb-1 block text-label-2">Current password (to change password)</span>
                  <input
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    type="password"
                    autoComplete="current-password"
                    placeholder="Leave blank if unchanged"
                    className="t-subheadline w-full rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                  />
                </label>
              )}
              <label className="block">
                <span className="t-caption mb-1 block text-label-2">{user.hasPassword ? 'New password' : 'Set password (min 6 chars)'}</span>
                <input
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  type="password"
                  autoComplete="new-password"
                  placeholder="Min 6 characters"
                  className="t-subheadline w-full rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={savingAccount}
              className="press t-caption mt-3 rounded-[var(--r-sm)] bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-40"
            >
              {savingAccount ? 'Saving…' : 'Save account'}
            </button>
          </form>
        )}

        {/* Admin: Family Accounts */}
        {user?.role === 'admin' && (
          <div className="mt-4 rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
            <h2 className="t-title-3 font-semibold">Accounts & Isolated Libraries</h2>
            <p className="t-caption mt-1 text-label-3">
              Each account has its own private songs folder, playlists, favourites, downloads, and playback room.
            </p>

            <ul className="mt-3 space-y-2" role="list">
              {familyUsers.map((acct) => (
                <li key={acct.id} className="rounded-[var(--r-sm)] border border-[var(--sep)] px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="t-subheadline font-medium truncate">
                        {acct.displayName}{' '}
                        <span className="text-label-3 font-normal">@{acct.username}</span>
                      </p>
                      <p className="t-caption text-label-3">
                        {acct.role === 'admin' ? 'Admin' : 'Member'} · {acct.songCount ?? 0} songs
                      </p>
                    </div>
                    {acct.role !== 'admin' && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setResetTargetId(resetTargetId === acct.id ? null : acct.id);
                            setResetPasswordVal('');
                          }}
                          className="press t-caption rounded-[var(--r-xs)] border border-[var(--sep)] px-2 py-1 text-label-2 hover:text-label"
                        >
                          Reset PW
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeMember(acct)}
                          className="press t-caption rounded-[var(--r-xs)] px-2 py-1 text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                  {resetTargetId === acct.id && (
                    <div className="mt-2 flex gap-2">
                      <input
                        type="password"
                        value={resetPasswordVal}
                        onChange={(e) => setResetPasswordVal(e.target.value)}
                        placeholder="New password (min 6 chars)"
                        className="t-caption min-w-0 flex-1 rounded-[var(--r-xs)] border border-[var(--sep)] bg-surface-2 px-2.5 py-1.5 outline-none focus:border-[var(--tint)]"
                      />
                      <button
                        type="button"
                        onClick={() => void resetMemberPassword(acct.id)}
                        disabled={resetPasswordVal.length < 6}
                        className="press t-caption rounded-[var(--r-xs)] bg-accent px-3 py-1.5 font-semibold text-on-accent disabled:opacity-40"
                      >
                        Set
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>

            <form onSubmit={(e) => void createMember(e)} className="mt-4 border-t border-[var(--sep)] pt-4">
              <p className="t-caption font-semibold text-label-2">Add new account</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                <input
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="Username (e.g. sister)"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="t-subheadline rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
                <input
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="Display name"
                  className="t-subheadline rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
                <input
                  value={newMemberPassword}
                  onChange={(e) => setNewMemberPassword(e.target.value)}
                  type="password"
                  placeholder="Password (min 6 chars)"
                  className="t-subheadline rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
              </div>
              <button
                type="submit"
                disabled={creatingMember || !newUsername.trim() || newMemberPassword.length < 6}
                className="press t-caption mt-2.5 rounded-[var(--r-sm)] bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-40"
              >
                {creatingMember ? 'Creating…' : 'Create account'}
              </button>
            </form>
          </div>
        )}

        {/* This device */}
        <div className="mt-4 rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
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
                      if (e.key === 'Enter') void renameDevice();
                    }}
                    maxLength={40}
                    className="t-subheadline min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                  />
                  <button
                    onClick={() => void renameDevice()}
                    disabled={savingDevice || !draftName.trim() || draftName.trim() === me.name}
                    className="press t-caption shrink-0 rounded-[var(--r-sm)] bg-accent px-3 py-2 font-semibold text-on-accent disabled:opacity-40"
                  >
                    {savingDevice ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </label>
            </>
          ) : (
            <p className="t-caption mt-2 text-label-3">Signed in with access token.</p>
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
            Each browser holds a long-lived session for your account. Revoking one signs it out.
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

        {authRequired && (me || user) && (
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
