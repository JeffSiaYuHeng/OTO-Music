import { artistVariants, stripVersionNoise } from './order';

export function normLyricText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, '');
}

export function cleanTitleForSearch(raw: string): string {
  let out = stripVersionNoise(raw);
  out = out.replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i, '').trim();
  out = out.replace(/[（(【\[][^）)】\]]*[）)】\]]/g, ' ').replace(/\s+/g, ' ').trim();
  return out || raw.trim();
}

export function buildArtistCandidates(rawArtist: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (v: string) => {
    const t = v.trim();
    if (!t || t.toLowerCase() === 'unknown artist') return;
    const k = t.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(t);
  };

  push(rawArtist);
  for (const part of rawArtist.split(/\s*(?:&|,|\/|、|×|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b)\s*/i)) {
    push(part);
  }
  for (const v of artistVariants(rawArtist)) {
    push(v);
  }
  const cjkOnly = rawArtist.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g)?.join(' ');
  if (cjkOnly) push(cjkOnly);
  const latinOnly = rawArtist.match(/[A-Za-z][A-Za-z0-9' .-]{1,}/g)?.join(' ').trim();
  if (latinOnly && latinOnly.length >= 2) push(latinOnly);

  return out.slice(0, 6);
}

export function isDistinctiveTitle(title: string): boolean {
  const n = normLyricText(title);
  const hasCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(n);
  return hasCjk ? n.length >= 2 : n.length >= 4;
}

export function matchTitleScore(candidateTitle: string, targetTitle: string): number {
  const a = normLyricText(cleanTitleForSearch(candidateTitle));
  const b = normLyricText(cleanTitleForSearch(targetTitle));
  if (!a || !b) return 0;
  if (a === b) return 45;

  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);
  const hasCjk = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(a + b);
  const minThreshold = hasCjk ? 2 : 4;

  if (minLen >= minThreshold && minLen / maxLen >= 0.5 && (a.includes(b) || b.includes(a))) {
    return 25;
  }
  return 0;
}

export function artistMatchesAny(candidateArtist: string, artistCandidates: string[]): boolean {
  const cand = normLyricText(candidateArtist);
  if (!cand) return false;
  for (const a of artistCandidates) {
    const na = normLyricText(a);
    if (na.length >= 2 && (cand.includes(na) || na.includes(cand))) return true;
  }
  return false;
}

export interface CandidateScoreInput {
  candidateTitle?: string;
  candidateArtist?: string;
  candidateDurationSec?: number;
  hasSynced?: boolean;
  targetCleanTitle: string;
  artistCandidates: string[];
  targetDurationSec: number;
  /** True when the search query did not include the artist name. */
  strictTitleOnly?: boolean;
}

/**
 * Score a lyrics candidate; returns `-1` when it should be rejected outright
 * so unrelated songs are never cached or shown as false positives.
 */
export function scoreLyricCandidate(input: CandidateScoreInput): number {
  const tScore = input.candidateTitle
    ? matchTitleScore(input.candidateTitle, input.targetCleanTitle)
    : 0;
  if (tScore === 0) return -1;

  const aMatch = input.candidateArtist
    ? artistMatchesAny(input.candidateArtist, input.artistCandidates)
    : false;
  const durDiff =
    input.targetDurationSec > 0 &&
    input.candidateDurationSec &&
    input.candidateDurationSec > 0
      ? Math.abs(input.candidateDurationSec - input.targetDurationSec)
      : null;

  // Reject if artist does not match AND duration is either missing or >12s off
  if (!aMatch && (durDiff === null || durDiff > 12)) {
    return -1;
  }
  // In title-only searches, require artist match or very tight duration (<=8s)
  if (input.strictTitleOnly && !aMatch && (durDiff === null || durDiff > 8)) {
    return -1;
  }
  // Even if artist matches, reject obvious wrong cuts (>35s duration mismatch)
  if (durDiff !== null && durDiff > 35) {
    return -1;
  }

  let score = tScore;
  if (input.hasSynced) score += 25;
  if (aMatch) score += 40;
  if (durDiff !== null) {
    if (durDiff <= 3) score += 30;
    else if (durDiff <= 8) score += 18;
    else if (durDiff <= 18) score += 6;
    else score -= 15;
  }

  return score >= 65 ? score : -1;
}
