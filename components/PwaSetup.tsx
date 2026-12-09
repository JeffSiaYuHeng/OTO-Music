'use client';

import { useEffect } from 'react';

/**
 * Registers the service worker.
 *
 * Only in production: in `next dev` the worker would cache the dev bundle and
 * serve stale modules, which makes hot reload look broken.
 */
export default function PwaSetup() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* registration is an enhancement; playback must not depend on it */
      });
    };

    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }, []);

  return null;
}
