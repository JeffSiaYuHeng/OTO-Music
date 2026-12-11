export interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

// localStorage, not sessionStorage: the previous choice signed the user out on
// every tab close, which made the app feel broken on a phone.
const KEY_STORAGE = 'oto.accessKey';

let accessKey = '';

/**
 * Remember the token supplied via `?key=`.
 *
 * Stored in localStorage so it survives a tab close. The profile cookie is the
 * durable credential; this copy exists because `fetch` needs the header and the
 * cookie is HttpOnly.
 */
export function setAccessKey(key: string): void {
  accessKey = key;
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    /* storage disabled: keep it in memory for this page load only */
  }
}

export function getAccessKey(): string {
  if (accessKey) return accessKey;
  try {
    accessKey = localStorage.getItem(KEY_STORAGE) ?? '';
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

  // `credentials: 'same-origin'` lets the HttpOnly profile cookie authenticate
  // requests that carry no explicit key.
  const res = await fetch(path, { ...init, headers, cache: 'no-store', credentials: 'same-origin' });
  const payload = (await res.json().catch(() => ({ ok: false, error: res.statusText }))) as ApiEnvelope<T>;

  if (res.status === 401) {
    throw new Error('Session expired — please sign in again.');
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

/**
 * Request a cached WebP thumbnail for local /api/media cover art.
 * Keeps external URLs (e.g. online search artwork) untouched.
 */
export function thumbUrl(coverUrl: string, width: 160 | 320 = 160): string {
  if (!coverUrl || !coverUrl.startsWith('/api/media/')) return coverUrl;
  const sep = coverUrl.includes('?') ? '&' : '?';
  return `${coverUrl}${sep}w=${width}`;
}
