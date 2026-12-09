import type { MetadataProvider, ProviderResult } from './types';

/**
 * NetEase Cloud Music, used as a *catalogue corrector* rather than a genre
 * source.
 *
 * Its public endpoints expose no genre field — that lives behind the logged-in
 * mobile API — but its search nails the original Chinese/HK/Taiwan artist and
 * album names, which the Western providers mangle. A library built from
 * YouTube searches ends up with "Alphonse Elric" as the artist of 卢广仲's
 * 100種生活; NetEase returns the real name.
 *
 * Only the unencrypted endpoints are used. /api/search/get/web returns an
 * encrypted blob; /api/search/get (without /web) still answers in plain JSON.
 */
const HOST = 'https://music.163.com';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';

interface NeSong {
  id?: number;
  name?: string;
  artists?: Array<{ name?: string }>;
  album?: { name?: string; publishTime?: number };
  duration?: number;
}

interface NeSearch {
  result?: { songs?: NeSong[]; songCount?: number };
}

const lastCall = { at: 0 };

/** NetEase rate-limits aggressively; one request every 600 ms is safe. */
async function throttle(): Promise<void> {
  const elapsed = Date.now() - lastCall.at;
  if (elapsed < 600) await new Promise((r) => setTimeout(r, 600 - elapsed));
  lastCall.at = Date.now();
}

async function search(query: string): Promise<NeSong[]> {
  await throttle();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  try {
    const res = await fetch(
      `${HOST}/api/search/get?s=${encodeURIComponent(query)}&type=1&limit=5`,
      {
        signal: controller.signal,
        headers: { 'user-agent': UA, referer: `${HOST}/` },
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as NeSearch;
    return data.result?.songs ?? [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function score(song: NeSong, title: string, artist: string): number {
  const wantTitle = title.toLowerCase().trim();
  const gotTitle = (song.name ?? '').toLowerCase().trim();

  let score = 0;
  if (gotTitle === wantTitle) score += 60;
  else if (gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle)) score += 30;

  // A remix/cover album name is a strong sign this is not the original.
  if (/钢琴|纯音乐|伴奏|翻唱|cover|remix|instrumental/i.test(song.album?.name ?? '')) score -= 40;

  if (artist) {
    const want = artist.toLowerCase();
    const got = (song.artists ?? []).map((a) => (a.name ?? '').toLowerCase()).join(' ');
    if (got.includes(want) || want.includes(got)) score += 10;
  }
  return score;
}

export const neteaseProvider: MetadataProvider = {
  name: 'netease',
  enabled: () => process.env.NETEASE_ENABLED !== '0',
  async lookup(title, artist = ''): Promise<ProviderResult | null> {
    const hits = await search(`${artist} ${title}`.trim());
    if (hits.length === 0) return null;

    // Only trust a clearly better-than-noise match; a wrong artist rename is
    // far more damaging than a missing one.
    const ranked = hits.map((h) => ({ h, s: score(h, title, artist) })).sort((a, b) => b.s - a.s)[0];
    if (!ranked || ranked.s < 55) return null;

    const best = ranked.h;
    const year = best.album?.publishTime
      ? Number(new Date(best.album.publishTime).getFullYear())
      : undefined;

    return {
      title: best.name ?? title,
      artist: best.artists?.map((a) => a.name).filter(Boolean).join(', ') ?? artist,
      album: best.album?.name ?? '',
      coverUrl: '',
      year: Number.isFinite(year) ? year : undefined,
      duration: best.duration ? Math.round(best.duration / 1000) : undefined,
    };
  },
};
