#!/usr/bin/env node
/**
 * Headless music host.
 *
 * Runs a browser that does the actual audio playback, so the server has a
 * device to talk to even when no human has a tab open. Other devices connect as
 * remotes and control it over the SSE channel.
 *
 * Why a real browser and not a server-side player: the library's audio pipeline
 * (cross-fade, Media Session, position reporting) already lives in the web app.
 * Reimplementing it in Node would duplicate all of it and drift.
 *
 * Headed, on the machine's X display — headless Chromium happily advances
 * currentTime while writing silence to the audio sink, which looks like it
 * works and produces no sound.
 *
 * Env:
 *   OTO_BASE_URL    server base, default http://127.0.0.1:3400
 *   OTO_SETTINGS    path to .settings.json for the token
 *   OTO_PROFILE_DIR browser profile dir, kept so the device id and name survive
 *   OTO_DEVICE_NAME label shown in the device picker
 *   OTO_VOLUME      initial volume 0..1, default 0.5
 *   OTO_AUTOPLAY    "1" to start playing the first track on launch
 *   DISPLAY         required; the X display to render on
 */
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const BASE = process.env.OTO_BASE_URL ?? 'http://127.0.0.1:3400';
const SETTINGS = process.env.OTO_SETTINGS ?? '/home/jsyh/OTO-Music/.settings.json';
const PROFILE_DIR =
  process.env.OTO_PROFILE_DIR ?? path.join(os.homedir(), '.local/share/oto-host-player');
const NAME = process.env.OTO_DEVICE_NAME ?? 'OTO Host';
const VOLUME = Number(process.env.OTO_VOLUME ?? '0.5');
const AUTOPLAY = process.env.OTO_AUTOPLAY === '1';

const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args);

async function readToken() {
  try {
    return JSON.parse(await fs.readFile(SETTINGS, 'utf8')).accessToken ?? '';
  } catch {
    return '';
  }
}

const token = await readToken();
if (!token) {
  console.error(`No access token in ${SETTINGS}`);
  process.exit(1);
}

/**
 * A persistent profile, not a throwaway one.
 *
 * Device identity lives in this profile's localStorage. With a fresh profile
 * per start the host reappeared as a new device on every restart, so the picker
 * filled with stale entries and nobody could recognise the machine with the
 * speakers.
 */
const browser = await chromium.launchPersistentContext(PROFILE_DIR, {
  headless: false,
  viewport: { width: 1024, height: 700 },
  args: [
    '--autoplay-policy=no-user-gesture-required',
    '--no-sandbox',
    '--disable-gpu',
    '--window-size=1024,700',
    // Keep audio in the browser process; the sandboxed audio service could not
    // reach the sound server on this host.
    '--disable-features=AudioServiceOutOfProcess',
  ],
});

const page = browser.pages()[0] ?? (await browser.newPage());

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  log('shutting down');
  await browser.close().catch(() => {});
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

/**
 * Wait for the document, not for network idle.
 *
 * The app holds an EventSource open for the whole session, so the connection
 * never goes idle and `networkidle` timed out after 30s — which killed the
 * service on most restarts and left the host missing from the picker.
 *
 * Retried as well: on boot the API can still be compiling its first request, and
 * a single 30s timeout should not cost the speaker machine its player role.
 */
async function open(retries = 5) {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      return;
    } catch (e) {
      if (attempt >= retries) throw e;
      log(`open failed (${attempt}/${retries}): ${e.message.split('\n')[0]}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

await open();
await page.waitForTimeout(2000);

// The picker labels a device from localStorage, not from the server profile, so
// the configured name has to be in place before the app registers itself.
await page.evaluate((n) => {
  try {
    localStorage.setItem('oto.deviceName', n);
  } catch {
    /* storage blocked; the default name is still usable */
  }
}, NAME);

// Sign in through the profile API so the browser is remembered and every
// subsequent request is authenticated by its cookie.
const signIn = await page.evaluate(async ([t, n]) => {
  const res = await fetch('/api/profile', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: t, name: n, platform: 'linux' }),
  });
  return res.status;
}, [token, NAME]);
log('sign-in:', signIn);

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);

await page.evaluate(async (n) => {
  await fetch('/api/profile', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: n }),
  });
}, NAME);

// Reach the song list and, if asked, start playing.
await page.getByRole('button', { name: /Library/i }).first().click().catch(() => {});
await page.waitForTimeout(800);
await page.getByRole('button', { name: /^Songs/ }).first().click().catch(() => {});
await page.waitForTimeout(1200);

/**
 * Claim the player role.
 *
 * Without this, whichever browser opened last stays active and the host — the
 * machine with the speakers — sits silent as a remote. The host is by definition
 * the device that should be playing.
 */
await page.evaluate(async () => {
  const id = localStorage.getItem('oto.deviceId');
  if (!id) return;
  await fetch('/api/player/devices', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, action: 'transfer' }),
  });
});
log('claimed player role');

/**
 * Start playing **after** claiming the role.
 *
 * The order matters: clicking play while still a remote is ignored by design, so
 * an earlier attempt here left the host silent and every indicator claiming it
 * was ready.
 */
if (AUTOPLAY) {
  const tracks = await page.locator('button[aria-label^="Play "]').count();
  if (tracks > 0) {
    await page.locator('button[aria-label^="Play "]').first().click();
  } else {
    // The desktop shell uses a different affordance; fall back to the API so the
    // host starts regardless of which layout rendered.
    await page.evaluate(async () => {
      await fetch('/api/player/control', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'play' }),
      });
    });
  }
  await page.waitForTimeout(3000);
  log('autoplay requested');
}

// Apply the configured volume to the element that actually plays.
await page.evaluate((v) => {
  const audio = document.querySelector('audio');
  if (audio) {
    audio.volume = v;
  }
}, VOLUME);

// Push the volume through the command channel too, so the server-side state and
// any remote's slider agree with what is actually coming out of the speakers.
await page.evaluate(async (v) => {
  await fetch('/api/player/control', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'volume', volume: v }),
  });
}, VOLUME);
log('volume set to', VOLUME);

const state = await page.evaluate(() => {
  const a = document.querySelector('audio');
  return {
    src: a?.getAttribute('src')?.split('/').pop(),
    paused: a?.paused,
    volume: a?.volume,
    title: navigator.mediaSession?.metadata?.title,
  };
});
log('ready:', JSON.stringify(state));

// Report periodically so the service log shows it is alive and what it plays.
setInterval(async () => {
  try {
    const s = await page.evaluate(() => {
      const a = document.querySelector('audio');
      return {
        paused: a?.paused,
        t: a ? Math.round(a.currentTime) : null,
        vol: a?.volume,
        title: navigator.mediaSession?.metadata?.title,
      };
    });
    log('alive:', JSON.stringify(s));
  } catch (e) {
    log('page gone:', e.message);
  }
}, 60_000);

await new Promise(() => {});
