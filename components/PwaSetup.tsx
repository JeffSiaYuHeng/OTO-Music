'use client';

import { useEffect, useRef, useState } from 'react';
import { pwaInstallController } from '@/lib/pwa-install';

function isZhLocale(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem('oto.lang');
    if (saved === 'zh') return true;
    if (saved === 'en') return false;
  } catch {
    // ignore
  }
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh');
}

/**
 * Registers the service worker, captures early `beforeinstallprompt` events,
 * and checks for new server builds so open PWAs/tabs can update with one tap.
 */
export default function PwaSetup() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [zh, setZh] = useState(false);
  const initialBuildIdRef = useRef<string | null>(null);
  const lastCheckAtRef = useRef(0);
  const regRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    setZh(isZhLocale());
    pwaInstallController.init();
    if (process.env.NODE_ENV !== 'production') return;

    const warmLoadedBundles = (reg: ServiceWorkerRegistration) => {
      window.setTimeout(() => {
        const worker = reg.active ?? navigator.serviceWorker?.controller;
        if (!worker) return;
        const urls = new Set<string>(['/']);
        document.querySelectorAll<HTMLScriptElement>('script[src]').forEach((el) => {
          try {
            const u = new URL(el.src, window.location.origin);
            if (u.origin === window.location.origin) urls.add(u.pathname + u.search);
          } catch {}
        });
        document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]').forEach((el) => {
          try {
            const u = new URL(el.href, window.location.origin);
            if (u.origin === window.location.origin) urls.add(u.pathname + u.search);
          } catch {}
        });
        worker.postMessage({ type: 'WARM_SHELL', urls: Array.from(urls) });
      }, 3200);
    };

    const checkServerVersion = async (force = false) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < 60_000) return;
      lastCheckAtRef.current = now;

      try {
        const res = await fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: string };
        if (!data.buildId || data.buildId === 'dev') return;
        if (!initialBuildIdRef.current) {
          initialBuildIdRef.current = data.buildId;
          return;
        }
        if (data.buildId !== initialBuildIdRef.current) {
          setZh(isZhLocale());
          setUpdateAvailable(true);
        }
      } catch {
        // Offline or transient network error
      }
    };

    void checkServerVersion(true);

    let hadController = false;
    const onControllerChange = () => {
      if (hadController) {
        setZh(isZhLocale());
        setUpdateAvailable(true);
      }
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      const register = () => {
        navigator.serviceWorker
          .register('/sw.js')
          .then((reg) => {
            regRef.current = reg;
            warmLoadedBundles(reg);
          })
          .catch(() => {
            /* registration is an enhancement; playback must not depend on it */
          });
      };

      if (document.readyState === 'complete') register();
      else window.addEventListener('load', register, { once: true });
    }

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      void checkServerVersion(false);
      void regRef.current?.update().catch(() => {});
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkServerVersion(false);
      }
    }, 5 * 60_000);

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, []);

  const applyUpdate = async () => {
    setUpdating(true);
    try {
      navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_SHELL' });
      if (typeof caches !== 'undefined') {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((k) => k.startsWith('oto-shell-')).map((k) => caches.delete(k)),
        );
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };

  if (!updateAvailable) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{ top: 'max(12px, calc(env(safe-area-inset-top) + 8px))' }}
      className="pointer-events-none fixed inset-x-0 z-[90] flex justify-center px-3"
    >
      <div
        className="oto-glass pointer-events-auto flex max-w-[calc(100vw-24px)] items-center gap-2.5 rounded-full border border-white/15 bg-[#1f1f24]/92 py-1.5 pl-3.5 pr-1.5 text-xs text-white shadow-xl backdrop-blur-xl"
        style={{ animation: 'oto-menu-in 260ms cubic-bezier(0.32, 0.72, 0, 1) both' }}
      >
        <span className="size-2 shrink-0 rounded-full bg-[var(--tint)]" />
        <span className="min-w-0 truncate font-medium">
          {zh ? '发现新版本' : 'New version available'}
        </span>
        <button
          type="button"
          disabled={updating}
          onClick={() => void applyUpdate()}
          className="press shrink-0 whitespace-nowrap rounded-full bg-[var(--tint)] px-3 py-1 text-[11.5px] font-semibold text-white hover:brightness-110 disabled:opacity-60"
        >
          {updating ? (zh ? '更新中…' : 'Updating…') : zh ? '立即更新' : 'Update'}
        </button>
        <button
          type="button"
          onClick={() => setUpdateAvailable(false)}
          aria-label={zh ? '稍后' : 'Dismiss'}
          className="grid size-6 shrink-0 place-items-center rounded-full text-white/55 hover:bg-white/10 hover:text-white"
        >
          ×
        </button>
      </div>
    </div>
  );
}
