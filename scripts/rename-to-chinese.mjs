// Rename romanised artist names to their Chinese originals using NetEase.
//
//   node scripts/rename-to-chinese.mjs --dry-run   # preview only
//   node scripts/rename-to-chinese.mjs --apply
//
// Only artists whose catalogue is mostly CJK-titled are considered, so a
// genuinely English act is never renamed.

const BASE = process.env.OTO_BASE_URL ?? 'http://127.0.0.1:3400';
const SETTINGS = process.env.OTO_SETTINGS ?? '/home/jsyh/OTO-Music/.settings.json';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
const CJK = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;

const fs = await import('node:fs/promises');
const token = JSON.parse(await fs.readFile(SETTINGS, 'utf8')).accessToken;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, method = 'GET', body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
}

async function neArtist(name) {
  const url = `https://music.163.com/api/search/get?s=${encodeURIComponent(name)}&type=100&limit=3`;
  const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://music.163.com/' } });
  const d = await res.json();
  const hits = d?.result?.artists ?? [];
  // Accept only when a returned alias matches the queried name exactly, which
  // proves the API resolved the same act rather than a similarly named one.
  const want = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return hits.find((a) => {
    const aliases = [a.name, ...(a.alias ?? [])].map((x) => (x ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''));
    return aliases.includes(want);
  }) ?? null;
}

const apply = process.argv.includes('--apply');
const catalog = (await api('/api/songs')).data.songs;

// Group by artist, keeping only Latin-named acts with a mostly-CJK catalogue.
const stats = new Map();
for (const s of catalog) {
  const e = stats.get(s.artist) ?? { total: 0, cjk: 0, sample: null };
  e.total++;
  if (CJK.test(s.title)) e.cjk++;
  if (!e.sample && CJK.test(s.title)) e.sample = s.title;
  stats.set(s.artist, e);
}

const targets = [...stats.entries()].filter(
  ([name, e]) => /^[A-Za-z0-9 .'&,\-]+$/.test(name) && e.cjk > 0 && e.cjk / e.total >= 0.5,
);

console.log(`${targets.length} romanised artists to consider\n`);

const plan = [];
for (const [name, e] of targets) {
  const hit = await neArtist(name);
  await sleep(700);
  if (!hit) continue;
  const chinese = hit.name;
  // Skip when the name is already the same, or when the "Chinese" name has no
  // CJK characters at all (e.g. "The Chairs" stays as is).
  if (chinese.toLowerCase() === name.toLowerCase()) continue;
  if (!CJK.test(chinese)) continue;
  plan.push({ from: name, to: chinese, tracks: e.total, sample: e.sample });
}

console.log(`resolved: ${plan.length}\n`);
for (const p of plan) console.log(`  ${p.from.padEnd(24)} -> ${p.to.padEnd(18)} (${p.tracks} tracks) e.g. ${p.sample}`);

if (!apply) {
  console.log('\n(dry run — pass --apply to rename)');
  process.exit(0);
}

let done = 0;
for (const p of plan) {
  const songs = catalog.filter((s) => s.artist === p.from);
  for (const s of songs) {
    try {
      await api('/api/edit', 'POST', { filename: `${s.id}.mp3`, artist: p.to });
      done++;
    } catch {
      /* keep going */
    }
  }
  console.log(`  applied ${p.from} -> ${p.to} (${songs.length})`);
}
console.log(`\nrenamed ${done} tracks`);
