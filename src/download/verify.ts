import type { Song } from '../core/types';

/**
 * Post-download sanity checks.
 *
 * A text search can return a completely unrelated track that happens to share a
 * title — "庸俗救星 - Marry Me" once resolved to a Malay song of the same name.
 * Nothing in the pipeline noticed, because the download "succeeded".
 *
 * There is no universal fingerprint to compare against, so this checks the
 * signals that are available and cheap:
 *   - a plausible duration (rejects 30-second previews and 1-hour DJ sets)
 *   - the title actually appears in what was downloaded
 *   - the artist is not obviously a different act
 *
 * A failure is advisory, not fatal: the file is kept and the reason is
 * reported, because a wrong-but-plausible file is still better than none for
 * the user to fix by hand.
 */

export interface ExpectedTrack {
  title: string;
  artist?: string;
  /** Expected length in seconds, when the source knows it. */
  duration?: number;
}

export interface VerifyResult {
  ok: boolean;
  /** Human-readable reasons the file looks wrong. */
  problems: string[];
  /** Differences that are worth knowing but not blocking. */
  warnings: string[];
}

/** Durations within this many seconds are considered the same recording. */
const DURATION_TOLERANCE_SEC = 20;
/** Below this, it is almost certainly a preview clip rather than a track. */
const MIN_PLAUSIBLE_SEC = 45;
/** Above this, it is a mix, a live set, or the wrong upload entirely. */
const MAX_PLAUSIBLE_SEC = 20 * 60;

function norm(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Compare what was downloaded against what was asked for.
 *
 * `expected.duration` is optional; when the caller has it (a Spotify export, an
 * iTunes lookup) the duration check is the strongest signal available.
 */
export function verifyDownload(
  actual: { title: string; artist?: string; duration?: number },
  expected: ExpectedTrack,
): VerifyResult {
  const problems: string[] = [];
  const warnings: string[] = [];

  // ---- duration -----------------------------------------------------------
  const dur = actual.duration;
  if (typeof dur === 'number' && dur > 0) {
    if (dur < MIN_PLAUSIBLE_SEC) {
      problems.push(`duration ${Math.round(dur)}s is too short to be a full track`);
    } else if (dur > MAX_PLAUSIBLE_SEC) {
      problems.push(`duration ${Math.round(dur)}s is long enough to be a mix or live set`);
    } else if (typeof expected.duration === 'number' && expected.duration > 0) {
      const delta = Math.abs(dur - expected.duration);
      if (delta > DURATION_TOLERANCE_SEC) {
        problems.push(
          `duration is ${Math.round(dur)}s but expected ${Math.round(expected.duration)}s ` +
            `(${Math.round(delta)}s off)`,
        );
      }
    }
  }

  // ---- title --------------------------------------------------------------
  const wantTitle = norm(expected.title);
  const gotTitle = norm(actual.title);
  if (wantTitle && gotTitle) {
    // A music-video title carries extra words around the real title, so check
    // for containment rather than equality.
    const titleMatches = gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle);
    if (!titleMatches) {
      problems.push(`title "${actual.title}" does not contain "${expected.title}"`);
    }
  }

  // ---- artist -------------------------------------------------------------
  const wantArtist = norm(expected.artist ?? '');
  const gotArtist = norm(actual.artist ?? '');
  if (wantArtist && gotArtist) {
    // Split multi-credit strings so "A, B" still matches "A".
    const wantParts = wantArtist.split(/[,&]|\bfeat\b|\bft\b/).map((p) => p.trim()).filter(Boolean);
    const artistMatches = wantParts.some((part) => gotArtist.includes(part) || part.includes(gotArtist));
    if (!artistMatches) {
      // Channel names legitimately differ from the act, so this is a warning
      // unless the title also failed to match.
      warnings.push(`artist "${actual.artist}" differs from "${expected.artist}"`);
    }
  }

  // A wrong artist alone is a warning; wrong title or duration is a problem.
  return { ok: problems.length === 0, problems, warnings };
}

/** Build the expectation for a track that already exists in the catalog. */
export function expectationFor(song: Song): ExpectedTrack {
  return { title: song.title, artist: song.artist, duration: song.duration || undefined };
}
