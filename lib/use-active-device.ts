'use client';

import { useCallback, useEffect, useState } from 'react';
import { getDeviceId, getDeviceName, getDevicePlatform } from './device';
import { getAccessKey } from './client';

export interface DeviceInfo {
  id: string;
  name: string;
  platform: string;
  lastSeen: number;
  online: boolean;
}

/**
 * Register this device and track whether it is the active player.
 *
 * The active player is the only one that produces audio; every other connected
 * device acts as a remote. This is what stops two open tabs from playing the
 * same track at once.
 */
export function useActiveDevice() {
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const deviceId = typeof window === 'undefined' ? 'server' : getDeviceId();

  /**
   * The device endpoints are writes, so they need the access key the browser
   * already holds from `?key=`. Without it every call 401s and the registry
   * stays empty, which silently disables the whole Connect model.
   */
  const authed = useCallback((body?: unknown): RequestInit => {
    const key = getAccessKey();
    return {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(key ? { 'x-oto-key': key } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      cache: 'no-store',
      credentials: 'same-origin',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/player/devices', authed());
      const payload = await res.json();
      const data = payload?.data;
      if (data) {
        setDevices(data.devices ?? []);
        setActiveId(data.activeId ?? null);
      }
    } catch {
      /* offline; keep the last known state */
    }
  }, [authed]);

  // Register once, then heartbeat so the device is not pruned while idle.
  useEffect(() => {
    let cancelled = false;
    const register = async () => {
      try {
        const res = await fetch(
          '/api/player/devices',
          authed({
            id: deviceId,
            name: getDeviceName(),
            platform: getDevicePlatform(),
          }),
        );
        const payload = await res.json().catch(() => null);
        const data = payload?.data;
        if (!cancelled) {
          setReady(true);
          if (data && Array.isArray(data.devices)) {
            setDevices(data.devices);
            setActiveId(data.activeId ?? null);
            return;
          }
        }
        await refresh();
      } catch {
        // Offline or transient network blip: never trap the player in ready=false
        if (!cancelled) setReady(true);
      }
    };
    void register();

    const timer = setInterval(() => void register(), 30_000);
    const onWake = () => {
      if (document.visibilityState === 'visible') void register();
    };
    const onOnline = () => void register();
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('online', onOnline);
      // Tell the server this device is going away, so control can move on.
      void fetch(
        '/api/player/devices',
        { ...authed({ id: deviceId, action: 'leave' }), keepalive: true },
      ).catch(() => {});
    };
  }, [deviceId, refresh, authed]);

  const transferTo = useCallback(
    async (id: string) => {
      try {
        const res = await fetch('/api/player/devices', authed({ id, action: 'transfer' }));
        const payload = await res.json().catch(() => null);
        const data = payload?.data;
        if (data && Array.isArray(data.devices)) {
          setDevices(data.devices);
          setActiveId(data.activeId ?? null);
          return;
        }
        await refresh();
      } catch {
        /* ignore */
      }
    },
    [refresh, authed],
  );

  /**
   * Make this device the player.
   *
   * A dedicated host (the machine wired to the speakers) calls this on start:
   * without it, whichever browser happened to open last stays active and the
   * host is stuck as a silent remote.
   */
  const claim = useCallback(async () => {
    try {
      await fetch('/api/player/devices', authed({ id: deviceId, action: 'transfer' }));
      await refresh();
    } catch {
      /* ignore */
    }
  }, [deviceId, authed, refresh]);

  const activeOnlineOther =
    activeId !== null &&
    activeId !== deviceId &&
    devices.some((d) => d.id === activeId && d.online);

  return {
    deviceId,
    devices,
    activeId,
    claim,
    /** Play locally if no other online device currently holds active playback. */
    isPlayer: ready && !activeOnlineOther,
    transferTo,
    refresh,
  };
}
