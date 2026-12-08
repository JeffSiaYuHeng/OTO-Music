export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

const KEY_STORAGE = 'oto.accessKey';

let accessKey = '';

/**
 * Remember the token supplied via `?key=`. Kept in sessionStorage only, so it
 * disappears when the tab closes; the API also accepts a cookie for direct use.
 */
export function setAccessKey(key: string): void {
  accessKey = key;
  try {
    if (key) sessionStorage.setItem(KEY_STORAGE, key);
    else sessionStorage.removeItem(KEY_STORAGE);
  } catch {
    /* storage disabled: keep it in memory for this page load only */
  }
}

export function getAccessKey(): string {
  if (accessKey) return accessKey;
  try {
    accessKey = sessionStorage.getItem(KEY_STORAGE) ?? '';
  } catch {
    accessKey = '';
  }
  return accessKey;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    ...(init?.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
    ...((init?.headers as Record<string, string> | undefined) ?? {}),
  };
  const key = getAccessKey();
  if (key) headers['x-oto-key'] = key;

  const res = await fetch(path, { ...init, headers, cache: 'no-store' });
  const payload = (await res.json().catch(() => ({ ok: false, error: res.statusText }))) as ApiEnvelope<T>;

  if (res.status === 401) {
    throw new Error('Unauthorized — open the app URL with ?key=<your token> once.');
  }
  if (!res.ok || !payload.ok) throw new Error(payload.error ?? `Request failed (${res.status})`);
  return payload.data as T;
}

export function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtBytes(bytes: number): string {
  if (!bytes) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}
