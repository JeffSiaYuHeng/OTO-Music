'use client';

/**
 * This device's identity.
 *
 * Stored in localStorage so a reload is the same device rather than a new one
 * appearing in the picker each time. The name is derived from the platform, not
 * asked for: a music remote should not need onboarding.
 */

const KEY = 'oto.deviceId';
const NAME_KEY = 'oto.deviceName';

export type DevicePlatform = 'ios' | 'android' | 'macos' | 'windows' | 'linux' | 'web';

function detectPlatform(): DevicePlatform {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent;
  // iPadOS reports as Macintosh but has touch; check that before macOS.
  if (/iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/.test(ua)) return 'macos';
  if (/Windows/.test(ua)) return 'windows';
  if (/Linux/.test(ua)) return 'linux';
  return 'web';
}

/**
 * A readable default name, disambiguated with a short suffix.
 *
 * Two browsers on the same OS both produced "Linux" in the device picker, which
 * makes it impossible to tell which one is playing. A 3-character suffix is
 * enough to distinguish them without looking like a machine id.
 */
function defaultName(platform: DevicePlatform, id: string): string {
  const base = (() => {
    switch (platform) {
      case 'ios':
        return 'iPhone';
      case 'android':
        return 'Android';
      case 'macos':
        return 'Mac';
      case 'windows':
        return 'Windows PC';
      case 'linux':
        return 'Linux';
      default:
        return 'Browser';
    }
  })();
  const suffix = id.replace(/^dev_/, '').slice(0, 3).toUpperCase();
  return suffix ? `${base} ${suffix}` : base;
}

export function getDeviceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = `dev_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    // Private mode with storage blocked: a per-load id still works, it just
    // will not survive a reload.
    return 'dev_ephemeral';
  }
}

export function getDeviceName(): string {
  if (typeof window === 'undefined') return 'Server';
  try {
    const saved = localStorage.getItem(NAME_KEY);
    if (saved) return saved;
    const name = defaultName(detectPlatform(), getDeviceId());
    localStorage.setItem(NAME_KEY, name);
    return name;
  } catch {
    return defaultName(detectPlatform(), getDeviceId());
  }
}

export function getDevicePlatform(): DevicePlatform {
  if (typeof window === 'undefined') return 'web';
  return detectPlatform();
}

export function setDeviceName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name.trim() || getDeviceName());
  } catch {
    /* ignore */
  }
}
