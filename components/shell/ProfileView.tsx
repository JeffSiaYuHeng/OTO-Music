'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Browsers,
  CloudArrowDown,
  Devices,
  ShieldCheck,
  SignOut,
  SlidersHorizontal,
  SpeakerHigh,
  Translate,
  UserCircle,
} from '@phosphor-icons/react';
import { fmtBytes, setAccessKey } from '@/lib/client';
import { useLanguage } from '@/lib/i18n';
import { usePwaInstall } from '@/lib/pwa-install';
import { useOffline } from '@/lib/offline';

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
  sessionCount?: number;
}

interface PendingInvite {
  token: string;
  kind: 'create' | 'reset';
  targetUserId?: string;
  username: string;
  displayName: string;
  createdAt: number;
  expiresAt: number;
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

function expiresIn(ms: number): string {
  const diff = ms - Date.now();
  if (diff <= 0) return 'expired';
  const hours = Math.ceil(diff / 3_600_000);
  if (hours < 24) return `${hours}h left`;
  return `${Math.ceil(hours / 24)}d left`;
}

function inviteUrlFor(token: string): string {
  if (typeof window === 'undefined') return `/?invite=${token}`;
  return `${window.location.origin}/?invite=${token}`;
}

export default function ProfileView({ onBack }: { onBack?: () => void }) {
  const { t, lang, setLang } = useLanguage();
  const [crossfadeSec, setCrossfadeSec] = useState<number>(() => {
    if (typeof window === 'undefined') return 3;
    try {
      const v = window.localStorage.getItem('oto.crossfadeSec');
      if (v !== null && Number.isFinite(Number(v))) return Number(v);
    } catch {}
    return 3;
  });
  function updateCrossfade(sec: number) {
    setCrossfadeSec(sec);
    try {
      window.localStorage.setItem('oto.crossfadeSec', String(sec));
    } catch {}
    window.dispatchEvent(new CustomEvent('oto:crossfade', { detail: sec }));
  }
  const { isStandalone, installed, triggerInstall } = usePwaInstall();
  const {
    stats: offlineStats,
    autoCacheEnabled,
    setAutoCacheEnabled,
    clearAutoCache,
    clearAllOffline,
    wipeOnSignOut,
  } = useOffline();
  const [me, setMe] = useState<Profile | null>(null);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [authRequired, setAuthRequired] = useState(true);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);

  // Admin state
  const [familyUsers, setFamilyUsers] = useState<AccountUser[]>([]);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [latestInviteUrl, setLatestInviteUrl] = useState('');
  const [copiedToken, setCopiedToken] = useState('');

  // Invite form (default) + optional direct create
  const [inviteUsername, setInviteUsername] = useState('');
  const [inviteDisplayName, setInviteDisplayName] = useState('');
  const [directPassword, setDirectPassword] = useState('');
  const [showDirectPassword, setShowDirectPassword] = useState(false);
  const [creatingInvite, setCreatingInvite] = useState(false);

  // Device rename
  const [draftName, setDraftName] = useState('');
  const [savingDevice, setSavingDevice] = useState(false);

  // Own account edit / password
  const [acctUsername, setAcctUsername] = useState('');
  const [acctDisplayName, setAcctDisplayName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);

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
        setInvites(usersData?.invites ?? []);
      } else {
        setFamilyUsers([]);
        setInvites([]);
      }
    } catch {
      setError('Could not load your account.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copyText(text: string, marker: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedToken(marker);
      setTimeout(() => setCopiedToken((curr) => (curr === marker ? '' : curr)), 2200);
    } catch {
      setMessage(`Copy this link: ${text}`);
    }
  }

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

  async function submitNewUser(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteUsername.trim()) return;
    setCreatingInvite(true);
    setError('');
    setMessage('');
    try {
      if (showDirectPassword) {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            mode: 'direct',
            username: inviteUsername.trim(),
            displayName: inviteDisplayName.trim() || inviteUsername.trim(),
            password: directPassword,
          }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Could not create account');
        setInviteUsername('');
        setInviteDisplayName('');
        setDirectPassword('');
        setMessage(`Created account @${payload.data.user.username}.`);
      } else {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            mode: 'invite',
            username: inviteUsername.trim(),
            displayName: inviteDisplayName.trim() || inviteUsername.trim(),
          }),
        });
        const payload = await res.json();
        if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Could not create invite link');
        const url = inviteUrlFor(payload.data.invite.token);
        setLatestInviteUrl(url);
        setInviteUsername('');
        setInviteDisplayName('');
        setMessage(`First-time setup link ready for ${payload.data.invite.displayName}. Send it so they can set their own password.`);
        await copyText(url, 'latest');
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setCreatingInvite(false);
    }
  }

  async function createResetLink(acct: AccountUser) {
    setError('');
    setMessage('');
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ mode: 'reset-invite', id: acct.id }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Could not create reset link');
      const url = inviteUrlFor(payload.data.invite.token);
      setLatestInviteUrl(url);
      setMessage(`One-time password reset link generated for @${acct.username}.`);
      await copyText(url, 'latest');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create reset link');
    }
  }

  async function revokeInviteLink(token: string) {
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/users?invite=${encodeURIComponent(token)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Revoke failed');
      setMessage('Invite link revoked.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revoke failed');
    }
  }

  async function signOutMemberDevices(acct: AccountUser) {
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/users?id=${encodeURIComponent(acct.id)}&revokeSessionsOnly=1`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Failed');
      setMessage(`Signed out all devices for @${acct.username}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    }
  }

  async function removeMember(acct: AccountUser) {
    if (
      !window.confirm(
        `Remove account "${acct.displayName}" (@${acct.username})? Their audio files remain safely on disk unless manually deleted.`,
      )
    ) {
      return;
    }
    setError('');
    setMessage('');
    try {
      const res = await fetch(`/api/users?id=${encodeURIComponent(acct.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Remove failed');
      setMessage(`Removed @${acct.username}.`);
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
    await fetch('/api/profile', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {});
    await wipeOnSignOut();
    setAccessKey('');
    window.location.reload();
  }

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-base" aria-label="Account">
      <header
        className="shrink-0 border-b border-white/[0.07] bg-base/80 px-4 pb-4 backdrop-blur-xl md:px-6"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + var(--space-4))' }}
      >
        <div className="mx-auto flex w-full max-w-[780px] items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back to Library"
                className="press grid size-[40px] shrink-0 place-items-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white/90 hover:bg-white/[0.14] md:hidden"
              >
                <svg className="size-[19px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
            )}
            <div className="grid size-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[var(--tint)] to-[#ff5e62] text-[16px] font-bold text-white shadow-[0_6px_18px_rgba(250,35,59,0.28)]">
              {(user?.displayName || 'O').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h1 className="t-title-1 truncate font-bold tracking-tight">{user ? user.displayName : 'Account'}</h1>
              <p className="t-caption mt-0.5 truncate text-label-3">
                {user
                  ? `@${user.username} · ${user.role === 'admin' ? 'Admin' : 'Member'} · Isolated library`
                  : authRequired
                    ? 'Signed in on this device'
                    : 'Authentication is disabled on this server'}
              </p>
            </div>
          </div>
          {user && (
            <span className="shrink-0 rounded-full border border-[color-mix(in_srgb,var(--tint)_30%,transparent)] bg-[color-mix(in_srgb,var(--tint)_14%,transparent)] px-3 py-1 t-caption-2 font-semibold text-accent-text">
              {user.role === 'admin' ? 'Admin' : 'Personal'}
            </span>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-4 py-5 pb-36 md:px-6 md:py-6">
        <div className="mx-auto w-full max-w-[780px] space-y-4">
        {message && (
          <p className="t-caption rounded-[14px] border border-[color-mix(in_srgb,var(--success)_30%,transparent)] bg-[color-mix(in_srgb,var(--success)_12%,transparent)] px-4 py-2.5 text-[var(--success)]">
            {message}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="t-caption rounded-[14px] border border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] px-4 py-2.5 text-[var(--danger)]"
          >
            {error}
          </p>
        )}

        {/* Playback Crossfade Setting */}
        <div
          data-tour="settings-preferences"
          className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-[color-mix(in_srgb,var(--tint)_16%,transparent)] text-[var(--tint-text)]">
                <SlidersHorizontal weight="light" className="size-[18px]" aria-hidden />
              </div>
              <div className="min-w-0">
                <h2 className="t-title-3 font-semibold">Crossfade</h2>
                <p className="t-caption mt-0.5 text-label-3">
                  Smoothly blend the end of one song into the next (foreground playback)
                </p>
              </div>
            </div>
            <div className="inline-flex rounded-full border border-white/[0.08] bg-white/[0.05] p-1">
              {[0, 3, 5].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => updateCrossfade(sec)}
                  className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-all ${
                    crossfadeSec === sec
                      ? 'bg-[var(--tint)] text-white shadow-sm'
                      : 'text-label-2 hover:text-label'
                  }`}
                >
                  {sec === 0 ? 'Off' : `${sec}s`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* PWA One-Click App Install Card */}
        <div className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-192.png" alt="" className="size-11 shrink-0 rounded-xl border border-white/10 shadow-sm" />
              <div className="min-w-0 flex-1">
                <h2 className="t-title-3 font-semibold">{t("pwa.cardTitle")}</h2>
                <p className="t-caption mt-0.5 text-label-3">
                  {isStandalone || installed ? t("pwa.installedDesc") : t("pwa.cardDesc")}
                </p>
              </div>
            </div>

            {isStandalone || installed ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--success)_16%,transparent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--success)]">
                <span>✓</span>
                <span>{t("pwa.installed")}</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                className="press inline-flex shrink-0 items-center gap-2 rounded-full bg-[var(--tint)] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:brightness-110"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3v12" />
                  <polyline points="7 10 12 15 17 10" />
                  <path d="M5 21h14" />
                </svg>
                <span>{t("pwa.installOneClick")}</span>
              </button>
            )}
          </div>
        </div>

        {/* Offline Listening & Local Storage Management Card */}
        <div className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-emerald-500/15 text-emerald-400">
                <CloudArrowDown weight="light" className="size-[18px]" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="t-title-3 font-semibold">{t("offline.cardTitle")}</h2>
                <p className="t-caption mt-0.5 text-label-3">{t("offline.cardDesc")}</p>
              </div>
            </div>
            <span className="tabular shrink-0 rounded-full border border-white/[0.08] bg-white/[0.05] px-3 py-1 text-xs font-semibold text-label">
              {offlineStats.totalBytes > 0 ? fmtBytes(offlineStats.totalBytes) : "0 MB"}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-label-2">
            <span className="rounded-lg border border-[var(--sep)] bg-surface-2 px-2.5 py-1">
              ✓ {t("offline.statPinned", { count: offlineStats.pinnedCount })} ({offlineStats.pinnedBytes > 0 ? fmtBytes(offlineStats.pinnedBytes) : "0 B"})
            </span>
            <span className="rounded-lg border border-[var(--sep)] bg-surface-2 px-2.5 py-1">
              ⚡ {t("offline.statAuto", { count: offlineStats.autoCount })} ({offlineStats.autoBytes > 0 ? fmtBytes(offlineStats.autoBytes) : "0 B"})
            </span>
          </div>

          {/* Spotify-style Auto Listen Cache Switch */}
          <div className="mt-3.5 flex items-center justify-between gap-3 rounded-xl border border-[var(--sep)] bg-surface-2 px-3.5 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="t-subheadline font-semibold text-label">{t("offline.autoTitle")}</p>
              <p className="t-caption-2 mt-0.5 text-label-3">{t("offline.autoDesc")}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoCacheEnabled}
              onClick={() => setAutoCacheEnabled(!autoCacheEnabled)}
              className={`press relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                autoCacheEnabled ? "bg-[var(--tint)]" : "bg-white/18"
              }`}
            >
              <span
                className={`inline-block size-5 transform rounded-full bg-white shadow transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  autoCacheEnabled ? "translate-x-5.5" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>

          {(offlineStats.autoCount > 0 || offlineStats.totalBytes > 0) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {offlineStats.autoCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearAutoCache();
                    setMessage(t("offline.clearedToast"));
                  }}
                  className="press t-caption rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-1.5 font-medium text-label-2 hover:text-label"
                >
                  {t("offline.clearAuto")}
                </button>
              )}
              {offlineStats.totalBytes > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearAllOffline();
                    setMessage(t("offline.clearedToast"));
                  }}
                  className="press t-caption rounded-[var(--r-sm)] border border-[color-mix(in_srgb,var(--danger)_40%,transparent)] px-3 py-1.5 font-medium text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
                >
                  {t("offline.clearAll")}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Preferences / Language Section */}
        <div className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-sky-500/15 text-sky-400">
              <Translate weight="light" className="size-[18px]" aria-hidden />
            </div>
            <div>
              <h2 className="t-title-3 font-semibold">{t("settings.preferences")}</h2>
              <p className="t-caption mt-0.5 text-label-3">
                {t("settings.languageDesc")}
              </p>
            </div>
          </div>

          <div className="mt-3">
            <span className="t-caption mb-1.5 block font-medium text-label-2">
              {t("settings.language")}
            </span>
            <div className="inline-flex rounded-xl border border-[var(--sep)] bg-surface-2 p-1">
              <button
                type="button"
                onClick={() => setLang("en")}
                className={`press px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  lang === "en"
                    ? "bg-[var(--tint)] text-white shadow-sm"
                    : "text-label-2 hover:text-label"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang("zh")}
                className={`press px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                  lang === "zh"
                    ? "bg-[var(--tint)] text-white shadow-sm"
                    : "text-label-2 hover:text-label"
                }`}
              >
                简体中文
              </button>
            </div>
          </div>

          {/* Desktop Keyboard Shortcuts Reference */}
          <div className="mt-4 hidden border-t border-[var(--sep)] pt-3.5 md:block">
            <p className="t-caption font-semibold text-label-2">{t("settings.shortcutsTitle")}</p>
            <p className="t-caption-2 mt-0.5 text-label-3">{t("settings.shortcutsDesc")}</p>
            <div className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-1.5 lg:grid-cols-4">
              {[
                ["Space", t("settings.scPlayPause")],
                ["← / →", t("settings.scSeek")],
                ["Shift + ← / →", t("settings.scTrack")],
                ["M", t("settings.scMute")],
                ["/ · ⌘K", t("settings.scSearch")],
                ["[", t("settings.scSidebar")],
                ["L / Q", t("settings.scLyricsQueue")],
                ["F", t("settings.scFullscreen")],
              ].map(([keys, desc]) => (
                <div key={keys} className="flex items-center justify-between gap-2 rounded-[var(--r-xs)] bg-surface-2 px-2.5 py-1.5">
                  <span className="t-caption-2 truncate text-label-2">{desc}</span>
                  <kbd className="shrink-0 rounded border border-white/15 bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-label">
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Admin Section: User Management & First-Time Invite Links */}
        {user?.role === 'admin' && (
          <div className="rounded-[20px] border border-[color-mix(in_srgb,var(--tint)_35%,rgba(255,255,255,0.08))] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-[color-mix(in_srgb,var(--tint)_16%,transparent)] text-[var(--tint-text)]">
                  <ShieldCheck weight="light" className="size-[18px]" aria-hidden />
                </div>
                <div className="min-w-0">
                  <h2 className="t-title-3 font-semibold">Admin · User Management</h2>
                  <p className="t-caption mt-0.5 text-label-3">
                    Send a one-time invite URL so someone can set their own password and get a private library where they can download songs.
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--tint)_16%,transparent)] px-2.5 py-0.5 t-caption-2 font-semibold text-accent-text">
                Admin
              </span>
            </div>

            {/* Freshly generated link callout */}
            {latestInviteUrl && (
              <div className="mt-3 rounded-[var(--r-md)] border border-[color-mix(in_srgb,var(--tint)_40%,transparent)] bg-[color-mix(in_srgb,var(--tint)_10%,transparent)] p-3">
                <p className="t-caption font-semibold text-label">Share this one-time setup link</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    readOnly
                    value={latestInviteUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="t-caption min-w-0 flex-1 rounded-[var(--r-xs)] border border-[var(--sep)] bg-surface-2 px-2.5 py-1.5 font-mono text-label outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText(latestInviteUrl, 'latest')}
                    className="press t-caption shrink-0 rounded-[var(--r-xs)] bg-accent px-3 py-1.5 font-semibold text-on-accent"
                  >
                    {copiedToken === 'latest' ? 'Copied!' : 'Copy Link'}
                  </button>
                </div>
              </div>
            )}

            {/* Invite / Add user form */}
            <form onSubmit={(e) => void submitNewUser(e)} className="mt-4 rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2/40 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="t-caption font-semibold text-label-2">
                  {showDirectPassword ? 'Create account with password' : 'Invite new user (self-set password link)'}
                </p>
                <button
                  type="button"
                  onClick={() => setShowDirectPassword((v) => !v)}
                  className="t-caption-2 text-accent-text hover:underline"
                >
                  {showDirectPassword ? 'Use invite link instead' : 'Or set password directly'}
                </button>
              </div>
              <div className={`mt-2.5 grid gap-2 ${showDirectPassword ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                <input
                  value={inviteDisplayName}
                  onChange={(e) => setInviteDisplayName(e.target.value)}
                  placeholder="Name (e.g. Sister)"
                  className="t-subheadline rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
                <input
                  value={inviteUsername}
                  onChange={(e) => setInviteUsername(e.target.value)}
                  placeholder="Username (e.g. sister)"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="t-subheadline rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
                {showDirectPassword && (
                  <input
                    value={directPassword}
                    onChange={(e) => setDirectPassword(e.target.value)}
                    type="password"
                    placeholder="Password (min 6 chars)"
                    className="t-subheadline rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                  />
                )}
              </div>
              <button
                type="submit"
                disabled={
                  creatingInvite ||
                  !inviteUsername.trim() ||
                  (showDirectPassword && directPassword.length < 6)
                }
                className="press t-caption mt-2.5 rounded-[var(--r-sm)] bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-40"
              >
                {creatingInvite
                  ? 'Working…'
                  : showDirectPassword
                    ? 'Create account'
                    : 'Generate Invite Link'}
              </button>
            </form>

            {/* Pending Invites */}
            {invites.length > 0 && (
              <div className="mt-4">
                <p className="t-caption font-semibold text-label-2">Pending one-time links</p>
                <ul className="mt-2 space-y-1.5" role="list">
                  {invites.map((inv) => {
                    const url = inviteUrlFor(inv.token);
                    return (
                      <li
                        key={inv.token}
                        className="flex flex-wrap items-center gap-2 rounded-[var(--r-sm)] border border-[var(--sep)] px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="t-subheadline truncate">
                            {inv.displayName} <span className="text-label-3">@{inv.username}</span>
                          </p>
                          <p className="t-caption text-label-3">
                            {inv.kind === 'reset' ? 'Password reset' : 'First-time setup'} · {expiresIn(inv.expiresAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyText(url, inv.token)}
                          className="press t-caption rounded-[var(--r-xs)] border border-[var(--sep)] px-2.5 py-1 text-label-2 hover:text-label"
                        >
                          {copiedToken === inv.token ? 'Copied!' : 'Copy URL'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void revokeInviteLink(inv.token)}
                          className="press t-caption rounded-[var(--r-xs)] px-2 py-1 text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
                        >
                          Revoke
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Active Accounts */}
            <div className="mt-4">
              <p className="t-caption font-semibold text-label-2">Accounts ({familyUsers.length})</p>
              <ul className="mt-2 space-y-2" role="list">
                {familyUsers.map((acct) => (
                  <li key={acct.id} className="rounded-[var(--r-sm)] border border-[var(--sep)] px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="t-subheadline font-medium truncate">
                          {acct.displayName}{' '}
                          <span className="text-label-3 font-normal">@{acct.username}</span>
                        </p>
                        <p className="t-caption text-label-3">
                          {acct.role === 'admin' ? 'Admin' : 'Member'} · {acct.songCount ?? 0} songs · {acct.sessionCount ?? 0} active sessions
                        </p>
                      </div>
                      {acct.role !== 'admin' && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void createResetLink(acct)}
                            className="press t-caption rounded-[var(--r-xs)] border border-[var(--sep)] px-2 py-1 text-label-2 hover:text-label"
                          >
                            Reset Link
                          </button>
                          {(acct.sessionCount ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => void signOutMemberDevices(acct)}
                              className="press t-caption rounded-[var(--r-xs)] border border-[var(--sep)] px-2 py-1 text-label-2 hover:text-label"
                            >
                              Sign Out All
                            </button>
                          )}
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
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* Own account credentials */}
        {user && (
          <form onSubmit={(e) => void saveAccount(e)} className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
            <div className="flex items-center gap-3">
              <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-violet-500/15 text-violet-400">
                <UserCircle weight="light" className="size-[18px]" aria-hidden />
              </div>
              <h2 className="t-title-3 font-semibold">{t("settings.loginAndPassword")}</h2>
            </div>
            {!user.hasPassword && (
              <p className="t-caption mt-1 text-[var(--warning)]">
                Set a username and password so you can sign in cleanly without the access token.
              </p>
            )}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="t-caption mb-1 block text-label-2">{t("settings.displayName")}</span>
                <input
                  value={acctDisplayName}
                  onChange={(e) => setAcctDisplayName(e.target.value)}
                  maxLength={40}
                  className="t-subheadline w-full rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                />
              </label>
              <label className="block">
                <span className="t-caption mb-1 block text-label-2">{t("settings.username")}</span>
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
                  <span className="t-caption mb-1 block text-label-2">{t("settings.currentPassword")}</span>
                  <input
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    type="password"
                    autoComplete="current-password"
                    placeholder="Required to change password"
                    className="t-subheadline w-full rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
                  />
                </label>
              )}
              <label className="block">
                <span className="t-caption mb-1 block text-label-2">{user.hasPassword ? t("settings.newPassword") : t("settings.newPassword")}</span>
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
              {savingAccount ? '…' : t("settings.saveAccount")}
            </button>
          </form>
        )}

        {/* This device */}
        <div className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-amber-500/15 text-amber-400">
              <Devices weight="light" className="size-[18px]" aria-hidden />
            </div>
            <h2 className="t-title-3 font-semibold">{t("settings.thisDevice")}</h2>
          </div>
          {me ? (
            <>
              <p className="t-caption mt-1 text-label-3">
                <span aria-hidden>{PLATFORM_ICON[me.platform] ?? '🌐'} </span>
                {me.platform} · joined {ago(me.createdAt)}
              </p>

              <label className="mt-4 block">
                <span className="t-caption mb-1.5 block text-label-2">{t("settings.deviceName")}</span>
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
                    {savingDevice ? '…' : t("settings.save")}
                  </button>
                </div>
              </label>
            </>
          ) : (
            <p className="t-caption mt-2 text-label-3">Signed in with access token.</p>
          )}
        </div>

        {/* Playback output */}
        <div className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-indigo-500/15 text-indigo-400">
              <SpeakerHigh weight="light" className="size-[18px]" aria-hidden />
            </div>
            <h2 className="t-title-3 font-semibold">{t("settings.playbackOutput")}</h2>
          </div>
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
        <div className="rounded-[20px] border border-white/[0.08] bg-white/[0.035] p-5 shadow-[0_4px_24px_rgba(0,0,0,0.18)]">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-cyan-500/15 text-cyan-400">
              <Browsers weight="light" className="size-[18px]" aria-hidden />
            </div>
            <div>
              <h2 className="t-title-3 font-semibold">{t("settings.signedInBrowsers")}</h2>
              <p className="t-caption mt-0.5 text-label-3">
                {t("settings.sessionsDesc")}
              </p>
            </div>
          </div>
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
            className="press t-body flex w-full items-center justify-center gap-2 rounded-[16px] border border-[color-mix(in_srgb,var(--danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] py-3 font-semibold text-[var(--danger)] transition-colors hover:bg-[color-mix(in_srgb,var(--danger)_15%,transparent)]"
          >
            <SignOut weight="light" className="size-[18px]" aria-hidden />
            <span>{t("settings.signOut")}</span>
          </button>
        )}
        </div>
      </div>
    </section>
  );
}
