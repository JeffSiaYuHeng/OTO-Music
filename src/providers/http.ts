const DEFAULT_TIMEOUT = 8_000;

export async function fetchJson<T>(url: string, timeoutMs = DEFAULT_TIMEOUT): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': 'OTOMusic/2.0 (+https://github.com/JeffSiaYuHeng/OTO-Music)' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
