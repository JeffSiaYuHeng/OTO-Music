// Rebuild .cache/artist-aliases.json from the Spotify export + the library.
//
// The export names artists in Latin script; the library now stores Chinese.
// For every exported artist that is absent from the library but whose NetEase
// Chinese name IS present, record the pair so the imported order resolves.
//
//   node scripts/build-alias-map.mjs
import fs from 'node:fs/promises';

const BASE = process.env.OTO_BASE_URL ?? 'http://127.0.0.1:3400';
const SETTINGS = process.env.OTO_SETTINGS ?? '/home/jsyh/OTO-Music/.settings.json';
const EXPORT = process.env.OTO_EXPORT ?? '/tmp/spotify-liked-songs.json';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
const CJK = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const token = JSON.parse(await fs.readFile(SETTINGS, 'utf8')).accessToken;
const songs = (await (await fetch(`${BASE}/api/songs`, {
  headers: { authorization: `Bearer ${token}` },
})).json()).data.songs;

const libArtists = new Set(songs.map((s) => s.artist.toLowerCase()));
const exportData = JSON.parse(await fs.readFile(EXPORT, 'utf8'));

const latinArtists = new Set();
for (const t of exportData.tracks ?? []) {
  const a = (t.artists ?? [])[0];
  if (a && /^[A-Za-z0-9 .'&,\-]+$/.test(a) && !libArtists.has(a.toLowerCase())) {
    latinArtists.add(a);
  }
}

console.log(`export artists missing from library: ${latinArtists.size}`);

async function neArtist(name) {
  const url = `https://music.163.com/api/search/get?s=${encodeURIComponent(name)}&type=100&limit=3`;
  const res = await fetch(url, { headers: { 'user-agent': UA, referer: 'https://music.163.com/' } });
  const d = await res.json();
  return (d?.result?.artists ?? []).find((a) => {
    const want = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return [a.name, ...(a.alias ?? [])]
      .map((x) => (x ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''))
      .includes(want);
  }) ?? null;
}

const pairs = [];
for (const latin of latinArtists) {
  const hit = await neArtist(latin);
  await sleep(700);
  if (!hit || !CJK.test(hit.name)) continue;
  if (!libArtists.has(hit.name.toLowerCase())) continue; // not actually in the library
  pairs.push([latin, hit.name]);
}

console.log(`resolved pairs: ${pairs.length}`);
for (const [a, b] of pairs) console.log(`  ${a} -> ${b}`);

const map = {};
for (const [latin, chinese] of pairs) {
  map[latin] = [...new Set([...(map[latin] ?? []), chinese])];
}

// Write to the cache directory that the server reads.
const target = '/home/jsyh/OTO-Music/.cache/artist-aliases.json';
await fs.writeFile(target, JSON.stringify(map, null, 2) + '\n');
console.log(`\nwrote ${Object.keys(map).length} aliases to ${target}`);
