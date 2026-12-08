import { ILLEGAL_FILENAME_CHARS, MAX_FILENAME_LENGTH } from './config';

/** Remove characters that are illegal in file names on any OS. */
export function sanitizeFilename(input: string): string {
  const cleaned = input
    .replace(ILLEGAL_FILENAME_CHARS, '')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
  const trimmed = cleaned.length > MAX_FILENAME_LENGTH ? cleaned.slice(0, MAX_FILENAME_LENGTH) : cleaned;
  return trimmed || 'untitled';
}

/** Normalise for duplicate detection: casefold, strip punctuation, collapse spaces. */
export function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function containsChinese(text: string): boolean {
  return /[\u3400-\u4dbf\u4e00-\u9fff]/.test(text);
}

/** Strip YouTube noise: (Official Video), [MV], feat. credits, etc. */
export function cleanYoutubeTitle(title: string): string {
  return title
    .replace(/\((?:official|lyrics?|audio|video|mv|m\/v|hd|4k|live)[^)]*\)/gi, '')
    .replace(/\[(?:official|lyrics?|audio|video|mv|m\/v)[^\]]*\]/gi, '')
    .replace(/\b(?:official|lyrics?|audio|video|mv|hd|4k)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Split a "Artist - Title" string into parts. */
export function splitArtistTitle(input: string): { artist: string; title: string } {
  const idx = input.indexOf(' - ');
  if (idx === -1) return { artist: '', title: input.trim() };
  return {
    artist: input.slice(0, idx).trim(),
    title: input.slice(idx + 3).trim(),
  };
}
