'use client';

import { useEffect } from 'react';
import { pwaInstallController } from '@/lib/pwa-install';

/**
 * Registers the service worker and captures early `beforeinstallprompt` events.
 *
 * Service worker only registers in production: in `next dev` the worker would
 * cache the dev bundle and serve stale modules.
 */
export default function PwaSetup() {
  useEffect(() => {
    pwaInstallController.init();
    if (process.env.NODE_ENV !== 'production') return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const warmLoadedBundles = (reg: ServiceWorkerRegistration) => {
      window.setTimeout(() => {
        const worker = reg.active ?? navigator.serviceWorker.controller;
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

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => warmLoadedBundles(reg))
        .catch(() => {
          /* registration is an enhancement; playback must not depend on it */
        });
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);

  return null;
}
