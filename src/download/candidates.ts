import { spawn } from 'node:child_process';
import { requireBinary } from '../core/binaries';
import { splitArtistTitle } from '../core/text';
import type { DownloadCandidate } from '../core/types';

const MIN_PLAUSIBLE_SEC = 45;
const MAX_PLAUSIBLE_SEC = 20 * 60;
const SEARCH_TIMEOUT_MS = 18_000;

const UNWANTED_VARIANT_RE =
  /\b(cover|live|remix|nightcore|8d|slowed|reverb|sped\s*up|karaoke|instrumental|reaction|tutorial|piano\s*ver|guitar\s*ver|acoustic\s*cover|mashup|loop|1\s*hour)\b|翻唱|现场|現場|伴奏|纯音乐|純音樂|吉他版|钢琴版|鋼琴版|弹唱|彈唱|教学|教學|反应|反應|循环|循環/i;

const OFFICIAL_AUDIO_RE =
  /\b(official\s*audio|audio|topic|provided\s*to\s*youtube|auto-generated|vevo|official\s*music\s*video|official\s*mv|official\s*video)\b|官方|正式版|原版|純享/i;

function norm(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function charOverlapRatio(want: string, got: string): number {
  const w = want.replace(/\s+/g, '');
  const g = got.replace(/\s+/g, '');
  if (!w || !g) return 0;
  if (g.includes(w) || w.includes(g)) return 1;
  let hits = 0;
  const gotChars = new Set(g);
  for (const ch of w) {
    if (gotChars.has(ch)) hits += 1;
  }
  return hits / w.length;
}

/**
 * Score a candidate (0..100+) based on duration proximity, title/artist overlap,
 * official audio signals, and avoidance of unwanted covers/remixes unless requested.
 */
export function scoreCandidate(
  candidate: Omit<DownloadCandidate, 'score' | 'recommended'>,
  query: string,
  expectedDuration?: number,
): number {
  let score = 0;
  const dur = candidate.duration || 0;

  // 1. Duration plausibility & proximity
  if (dur > 0) {
    if (dur < MIN_PLAUSIBLE_SEC) {
      score -= 60;
    } else if (dur > MAX_PLAUSIBLE_SEC) {
      score -= 60;
    } else if (expectedDuration && expectedDuration > 0) {
      const delta = Math.abs(dur - expectedDuration);
      if (delta <= 5) score += 48;
      else if (delta <= 12) score += 38;
      else if (delta <= 25) score += 24;
      else if (delta <= 45) score += 8;
      else score -= 25;
    } else {
      // Plausible song length (2m..6m) gets a small baseline boost
      if (dur >= 100 && dur <= 420) score += 14;
      else score += 6;
    }
  }

  // 2. Title & artist match
  const parsed = splitArtistTitle(query.trim());
  const wantTitle = norm(parsed.title || query);
  const wantArtist = norm(parsed.artist || '');
  const gotTitle = norm(candidate.title);
  const gotUploader = norm(candidate.uploader);
  const gotCombined = `${gotTitle} ${gotUploader}`.trim();

  if (wantTitle && gotTitle) {
    if (gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle)) {
      score += 36;
    } else {
      const ratio = charOverlapRatio(wantTitle, gotTitle);
      if (ratio >= 0.7) score += 24;
      else if (ratio >= 0.45) score += 10;
      else score -= 20;
    }
  }

  if (wantArtist) {
    if (gotCombined.includes(wantArtist) || charOverlapRatio(wantArtist, gotCombined) >= 0.7) {
      score += 14;
    }
  }

  // 3. Official audio / Topic channel preference
  if (/\btopic\b/i.test(candidate.uploader)) score += 18;
  if (OFFICIAL_AUDIO_RE.test(candidate.title) || OFFICIAL_AUDIO_RE.test(candidate.uploader)) {
    score += 10;
  }

  // 4. Prefer YouTube slightly over SoundCloud (SoundCloud often has 30s Go+ previews or covers)
  if (candidate.source === 'youtube') score += 6;

  // 5. Penalize covers/live/remixes/karaoke unless the user explicitly searched for them
  const queryWantsVariant = UNWANTED_VARIANT_RE.test(query);
  if (!queryWantsVariant && UNWANTED_VARIANT_RE.test(candidate.title)) {
    score -= 26;
  }

  return Math.round(score);
}

function runFlatSearch(searchExpr: string, source: 'youtube' | 'soundcloud'): Promise<Omit<DownloadCandidate, 'score' | 'recommended'>[]> {
  return new Promise((resolve) => {
    let ytdlp: string;
    try {
      ytdlp = requireBinary(process.env.YTDLP_PATH, 'yt-dlp');
    } catch {
      resolve([]);
      return;
    }

    const args = [
      '--flat-playlist',
      '--dump-json',
      '--no-warnings',
      '--skip-download',
      '--ignore-errors',
      searchExpr,
    ];

    const child = spawn(ytdlp, args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    let out = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      resolve(parseCandidateLines(out, source));
    }, SEARCH_TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf-8');
    });

    child.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve([]);
    });

    child.on('close', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(parseCandidateLines(out, source));
    });
  });
}

function parseCandidateLines(
  stdout: string,
  source: 'youtube' | 'soundcloud',
): Omit<DownloadCandidate, 'score' | 'recommended'>[] {
  const out: Omit<DownloadCandidate, 'score' | 'recommended'>[] = [];
  const seen = new Set<string>();

  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const id = String(obj.id ?? '').trim();
      const rawUrl = String(obj.webpage_url ?? obj.url ?? '').trim();
      const url =
        rawUrl && /^https?:\/\//i.test(rawUrl)
          ? rawUrl
          : source === 'youtube' && id
            ? `https://www.youtube.com/watch?v=${id}`
            : '';
      if (!url || seen.has(url)) continue;
      seen.add(url);

      const thumbs = Array.isArray(obj.thumbnails)
        ? (obj.thumbnails as Array<{ url?: string }>)
        : [];
      const thumbnail =
        String(obj.thumbnail ?? '') ||
        thumbs[thumbs.length - 1]?.url ||
        (source === 'youtube' && id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '');

      const duration = Math.round(Number(obj.duration ?? 0)) || 0;
      const title = String(obj.title ?? '').trim();
      if (!title) continue;

      out.push({
        id: id || url,
        title,
        uploader: String(obj.channel ?? obj.uploader ?? obj.artist ?? '').trim(),
        duration,
        thumbnail,
        url,
        source,
      });
    } catch {
      // Ignore malformed lines
    }
  }
  return out;
}

/**
 * Fetch lightweight candidate metadata from YouTube and SoundCloud in parallel
 * without downloading any audio, ranked by match quality.
 */
export async function searchCandidates(
  query: string,
  options?: { expectedDuration?: number; limitYt?: number; limitSc?: number },
): Promise<DownloadCandidate[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const limitYt = options?.limitYt ?? 5;
  const limitSc = options?.limitSc ?? 3;

  const [ytRaw, scRaw] = await Promise.all([
    limitYt > 0 ? runFlatSearch(`ytsearch${limitYt}:${trimmed}`, 'youtube') : Promise.resolve([]),
    limitSc > 0 ? runFlatSearch(`scsearch${limitSc}:${trimmed}`, 'soundcloud') : Promise.resolve([]),
  ]);

  const combined = [...ytRaw, ...scRaw];
  const scored: DownloadCandidate[] = combined
    .map((item) => ({
      ...item,
      score: scoreCandidate(item, trimmed, options?.expectedDuration),
    }))
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0 && scored[0].score >= 45) {
    scored[0].recommended = true;
  }

  return scored;
}

export function isYouTubePlaylistUrl(url: string): boolean {
  const trimmed = url.trim();
  return /^https?:\/\/(?:www\.|m\.|music\.)?youtube\.com\/playlist\?.*list=/i.test(trimmed);
}

/**
 * Expand a YouTube playlist URL into individual video entries (capped at maxItems)
 * without downloading any audio.
 */
export function expandYouTubePlaylist(
  playlistUrl: string,
  maxItems = 50,
): Promise<Array<{ url: string; title: string; duration?: number }>> {
  return new Promise((resolve) => {
    let ytdlp: string;
    try {
      ytdlp = requireBinary(process.env.YTDLP_PATH, 'yt-dlp');
    } catch {
      resolve([]);
      return;
    }

    const args = [
      '--flat-playlist',
      '--dump-json',
      '--playlist-end',
      String(maxItems),
      '--no-warnings',
      '--skip-download',
      '--ignore-errors',
      playlistUrl.trim(),
    ];

    const child = spawn(ytdlp, args, {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    let out = '';
    let settled = false;

    const parse = () => {
      const items = parseCandidateLines(out, 'youtube');
      return items.map((item) => ({
        url: item.url,
        title: item.title,
        duration: item.duration || undefined,
      }));
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      resolve(parse());
    }, 25_000);

    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf-8');
    });

    child.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve([]);
    });

    child.on('close', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(parse());
    });
  });
}

/**
 * Resolve a public Spotify track URL to "Artist - Title" via Spotify's oEmbed
 * and open-graph metadata so it can be downloaded through YouTube/SoundCloud.
 */
export async function resolveSpotifyTrack(url: string): Promise<{ query: string; title?: string; artist?: string } | null> {
  const trimmed = url.trim();
  if (!/^https?:\/\/(?:open\.)?spotify\.com\//i.test(trimmed)) return null;

  try {
    // 1. Try Spotify's official oEmbed endpoint first (fast JSON, reliable)
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(trimmed)}`;
    const oembedRes = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(8_000),
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    let title = '';
    if (oembedRes.ok) {
      const data = (await oembedRes.json()) as { title?: string };
      title = (data.title ?? '').trim();
    }

    // 2. Fetch page HTML <title> / og:description for artist name ("Title - song and lyrics by Artist | Spotify")
    let artist = '';
    try {
      const pageRes = await fetch(trimmed, {
        signal: AbortSignal.timeout(8_000),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; OTO-Music/2.0)' },
      });
      if (pageRes.ok) {
        const html = await pageRes.text();
        const titleMatch = /<title>([^<]+)<\/title>/i.exec(html);
        if (titleMatch) {
          const raw = titleMatch[1]
            .replace(/\s*\|\s*Spotify\s*$/i, '')
            .replace(/&amp;/g, '&')
            .replace(/&#x27;/g, "'")
            .replace(/&quot;/g, '"')
            .trim();
          const byMatch = /^(.+?)\s*-\s*song(?:\s+and\s+lyrics)?\s+by\s+(.+)$/i.exec(raw);
          if (byMatch) {
            title = title || byMatch[1].trim();
            artist = byMatch[2].trim();
          } else if (!title && raw) {
            title = raw;
          }
        }
        if (!artist) {
          const descMatch = /property="og:description"\s+content="([^"]+)"/i.exec(html);
          if (descMatch) {
            // Usually: "Artist · Song · 2023" or "Listen to Title on Spotify. Artist · Song · 2023."
            const parts = descMatch[1].split('·').map((s) => s.trim());
            if (parts.length >= 2) {
              const first = parts[0].replace(/^Listen to .+ on Spotify\.\s*/i, '').trim();
              if (first && first.toLowerCase() !== 'song') artist = first;
            }
          }
        }
      }
    } catch {
      // Fall back to oEmbed title alone
    }

    if (!title && !artist) return null;
    const query = artist && title ? `${artist} - ${title}` : title || artist;
    return { query, title: title || undefined, artist: artist || undefined };
  } catch {
    return null;
  }
}
