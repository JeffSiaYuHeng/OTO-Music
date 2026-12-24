const PREFIX = 'oto.lyricOffset.';

export function getLyricOffset(songId?: string): number {
  if (!songId || typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(`${PREFIX}${songId}`);
    if (!raw) return 0;
    const num = Number(raw);
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

export function setLyricOffset(songId: string, offsetSec: number): number {
  const rounded = Math.round(offsetSec * 10) / 10;
  if (typeof window !== 'undefined') {
    try {
      if (rounded === 0) window.localStorage.removeItem(`${PREFIX}${songId}`);
      else window.localStorage.setItem(`${PREFIX}${songId}`, String(rounded));
    } catch {
      // ignore
    }
  }
  return rounded;
}
