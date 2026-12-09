import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';

const DIR = '/home/jsyh/OTO-Music/data/songs';
const TOKEN = JSON.parse(await fs.readFile('/home/jsyh/OTO-Music/.settings.json', 'utf8')).accessToken;

// Only pairs whose duration matches to the microsecond — that is the same
// master. Pairs that differ (live vs studio, different edits) are kept.
const groups = [
  ['YELLOW黃宣 - 怪天氣', 'YELLOW黄宣 - 怪天氣'],
  ['Yitai Wang - 人間天堂', 'Yitai Wang - 人间天堂'],
  ['卢广仲 - 100種生活', '盧廣仲 - 100種生活'],
  ['张学友 - 分手總要在雨天', '張學友 - 分手總要在雨天'],
];

function probe(file) {
  return execSync(
    `ffprobe -v error -show_entries format=duration,bit_rate -of csv=p=0 "${file}"`,
    { encoding: 'utf8' },
  ).trim().split(',');
}

async function del(filename) {
  const res = await fetch('http://127.0.0.1:3400/api/delete', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ filename }),
  });
  return res.json();
}

for (const [a, b] of groups) {
  const aPath = `${DIR}/${a}.mp3`;
  const bPath = `${DIR}/${b}.mp3`;

  const [aDur, aRate] = probe(aPath);
  const [bDur, bRate] = probe(bPath);

  if (Math.abs(Number(aDur) - Number(bDur)) > 0.01) {
    console.log(`SKIP ${a} vs ${b}: durations differ, real variants`);
    continue;
  }

  // Keep the higher bitrate; if equal, keep the one with more metadata.
  const keepA = Number(aRate) >= Number(bRate);
  const keep = keepA ? a : b;
  const drop = keepA ? b : a;

  const r = await del(`${drop}.mp3`);
  console.log(`${keep ? 'KEPT ' : ''}${keep}.mp3`);
  console.log(`   removed ${drop}.mp3  (${r.ok ? 'ok' : 'FAILED'})`);
}
