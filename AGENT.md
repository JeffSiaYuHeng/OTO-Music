# AGENT.md

Orientation for anyone (human or agent) working in this repository.

OTO Music is a self-hosted music node: search → download → tag → stream. It
replaced a Flask app (`legacy/`) that only ran on one Windows laptop.

Read this first, then `design/design.md` before touching UI.

---

## 1. Where it runs

| Item | Value |
| --- | --- |
| Host | `jsyh` (Tailscale `100.80.13.37`) |
| Repo | `/home/jsyh/OTO-Music` |
| Port | **3400** (3333 is taken by Ikanbot on the same host) |
| Service | `systemctl --user status oto-music` |
| Logs | `journalctl --user -u oto-music -f` |
| Health | `curl -s localhost:3400/api/health` |

The service is a **user** unit with `Linger=yes`, so it starts on boot without a
login and restarts on crash. `ExecStart` uses the mise npm shim
(`/home/jsyh/.local/share/mise/shims/npm`) because systemd does not read shell
profiles.

Access URL with token: `./scripts/qr.sh` prints a scannable QR for the Tailscale
and LAN addresses.

### Hard rules for this host

- **Never `rsync --delete` into the repo.** It has twice wiped uncommitted work
  by another contributor. Copy single files with `scp`, or use git.
- **Stop the service before `npm run build`.** Building while `next start` runs
  corrupts `.next` (`ENOENT: pages-manifest.json`).
- **Never `pgrep -f <script>`** to check whether a background job is alive; it
  matches your own shell command. Use `ps -eo pid,cmd | grep … | grep -v "bash -c"`.

---

## 2. Layout

```
app/                 Next.js App Router: pages + API route handlers
components/          Client UI
  shell/             Sidebar, TrackList, GroupGrid, PlayBar, RightDrawer,
                     FullscreenPlayer, HomeView, DownloadView, mobile chrome
  PwaSetup.tsx       registers the service worker (production only)
src/core/            config, settings, auth, path-guard, binaries, text, types
src/providers/       metadata providers + aggregator + caches
src/download/        yt-dlp wrapper, ID3 tagger, pipeline, job queue
src/library/         catalog, duplicates, edit, upload, enrich, order,
                     collections, inherit, playlists, artist-aliases
src/storage/         StorageDriver abstraction (local disk today)
lib/                 browser helpers: api client, formatting, media-session
public/              manifest, service worker, generated icon set
design/              design.md (rules) + tokens.css (values)
deploy/              Dockerfile, docker-compose, systemd unit
scripts/             operational scripts (see §9)
tests/               node:test suites, run with tsx
legacy/              the original Flask app, kept for reference only
```

### Runtime data (git-ignored, never commit)

| Path | Contents |
| --- | --- |
| `data/songs/` | mp3 + cover files (~8 GB) |
| `.cache/catalog.json` | generated library index |
| `.cache/song-order.json` | imported playlist order |
| `.cache/artist-aliases.json` | romanised ↔ Chinese artist names |
| `.cache/playlists.json` | user playlists |
| `.cache/lyrics/` | LRCLIB / NetEase lyric cache |
| `.settings.json` | access token and settings (mode 0600) |

---

## 3. API

Every write endpoint needs a token: `X-OTO-Key`, `Authorization: Bearer`,
`?key=` or the `oto_key` cookie. Reads are open so a library is viewable without
a key; `/api/settings` and `/api/health` are the exceptions.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/health` | public; binaries, song count, queue depth |
| GET | `/api/songs` | catalog (`?refresh=1` rescans disk) |
| POST | `/api/catalog` | force rescan |
| POST | `/api/download` | `{ query, force? }` — duplicate check unless forced |
| GET | `/api/tasks` · `/api/tasks/:id` | queue state |
| DELETE | `/api/tasks` · `/api/tasks/:id` | clear finished / cancel queued |
| POST | `/api/duplicates` | `{ queries }` |
| POST | `/api/edit` | rename + retag one track |
| POST | `/api/delete` | remove track + cover |
| GET | `/api/enrich` | count of tracks missing metadata |
| POST | `/api/enrich` | `{ filename?, all?, apply?, fillGapsOnly?, correctArtists?, limit?, infer? }` |
| POST | `/api/upload` | multipart audio (+ optional cover) |
| GET | `/api/media/*` | Range-capable audio/cover streaming |
| GET/PUT | `/api/playlists` | playlist map |
| GET/POST/DELETE | `/api/order` | imported song order |
| GET | `/api/lyrics` | `?title&artist&album&duration` → synced LRC |
| GET | `/api/search` | iTunes search for the download screen |
| GET | `/api/binaries` | resolved yt-dlp / ffmpeg / ffprobe paths |

`POST /api/enrich { infer: true }` is special: it fills missing genres from
album/artist evidence already in the library, with **no network calls**.

---

## 4. Metadata pipeline

Order matters; each layer only fills what the previous one left empty.

1. **Providers** (`src/providers/`), queried in parallel via `index.ts`:
   - `itunes` — strongest for genre and year on Western catalogue
   - `deezer` — `/search` has **no** genre or year; `album/{id}` must be fetched
     separately for `genres` and `release_date`
   - `musicbrainz` — cover art via Cover Art Archive (release MBID); genres via
     `inc=genres+tags`, falling back to the **artist** entity, which is far
     better populated for CJK acts
   - `netease` — plain JSON only at `/api/search/get` (the `/web` variant is
     AES+RSA encrypted). It has **no genre field**; its value is returning the
     real Chinese/HK/Taiwan artist name where the others return a YouTube
     channel.
2. **Scoring** — title, artist, duration proximity, artwork. `confidence`
   excludes the artwork bonus; identity is only overridden above
   `TRUST_THRESHOLD` (60).
3. **Merging** — empty fields are filled from any candidate in score order, not
   just the winner, because the highest-scoring source is often the poorest.
   **Year is the earliest plausible year across all candidates**: streaming
   services report the year of the *reissue* a track sits on, so a 1971 single
   on a 2014 compilation comes back as 2014.
4. **Inheritance** (`src/library/inherit.ts`) — genre from the same album, then
   the same artist, using the most frequent value among classified siblings.
5. **Artist alias fallback** (`src/providers/artist-genre.ts`) — genre from the
   MusicBrainz artist entity, throttled to ~1 req/s, memoised, era tags ignored.

Lookups are cached for 24 h (`src/providers/cache.ts`); MusicBrainz rate-limits
at about one request per second.

---

## 5. Download pipeline

`src/download/ytdlp.ts` → `pipeline.ts` → `jobs.ts`.

Two yt-dlp flags are load-bearing and easy to break silently:

- **`--print` implies `--simulate`.** Without a following `--no-simulate`, the
  process fetches metadata and never writes audio. `tests/ytdlp.test.ts` asserts
  the pairing.
- **`--progress` is required** because yt-dlp hides the bar when stdout is not a
  TTY, which is always true for a spawned child.

Progress is written to stderr using `\r`, so the reader buffers per stream and
splits on `\r\n|\r|\n`. Progress is clamped to 99 until tagging finishes.

Failed text searches are retried against looser query forms (`queryVariants`):
brackets stripped, artist/title rejoined with a space, order reversed, title
alone. YouTube returns nothing for a glued CJK+Latin artist such as
"庸俗救星Vulgar Savior - Marry Me", and the fallback recovers it.

Text searches seed metadata from the **query**; direct YouTube URLs trust the
**uploader** (the uploader is authoritative for covers and live takes) — unless
that uploader looks like a channel or label, see below.

### Sources and retry order

A text query walks sources in order, and within each source walks the query
variants from loosest to most specific:

```
for source in [youtube, soundcloud]:
    for variant in queryVariants(query):
        download → validate → accept | discard and continue
```

The reasoning: a source that cannot find the track at all is worth abandoning
sooner than one that found the wrong version of it, so all variants are tried
against a source before moving on.

**A direct URL bypasses all of this.** An explicit link is never second-guessed;
it is fetched exactly as given.

### Content validation (`src/download/verify.ts`)

A text search can return an entirely different recording that happens to share
a title — "庸俗救星 - Marry Me" once resolved to a Malay song of the same name,
and nothing noticed because the download "succeeded".

`verifyDownload` compares what landed against what was asked for:

| Check | Severity | Why |
| --- | --- | --- |
| duration differs by > 20 s from the expected value | **fatal** | the strongest available signal |
| duration < 45 s | **fatal** | a preview clip, not a track |
| duration > 20 min | **fatal** | a mix or live set, not the track |
| requested title not contained in the downloaded title | **fatal** | a music-video title adds words around the real title, so containment not equality |
| artist differs | warning only | channel handles legitimately differ from the act |

Only the fatal cases are retried. Retrying on an artist difference would walk
every source and still fail, because "mitsumeband" is never going to equal
"ミツメ".

A rejection throws with a `REJECTED:` prefix so it can be distinguished from a
real download error; when every candidate is rejected the message says so rather
than reporting a generic failure. The staged file is deleted, so rejected audio
never reaches the library.

**Pass `duration` whenever it is known** (`POST /api/download { duration }`) —
a playlist export already carries it, and it is what would have caught the Malay
song instantly (300 s vs 226 s).

### Channel-name detection (`looksLikeChannel`)

YouTube uploader names are sometimes a label or handle rather than the act:
"mitsumeband" instead of ミツメ, "Vulgar Savior" instead of 庸俗救星Vulgar Savior.

The detector enables a provider override; it never blocks the uploader on its
own. It recognises explicit markers (official / channel / records / VEVO /
Topic) and run-together lowercase handles. It deliberately does **not** treat a
bare "music" suffix as a channel, because that is part of real act names
(Bethel Music, Modern Sky Music).

### Two silent bugs worth remembering

Both were implemented, compiled, and did nothing:

- the validation gate was inserted into `parseProgressLine`'s return instead of
  `attemptDownload`'s, so the validator was declared but never called
- the result object was returned anonymously (`return { ... }`), so there was no
  variable to hand to the validator

Neither showed up until a probe counted how many times the validator actually
ran. When adding a callback, assert that it is invoked, not just that it exists.

---

## 6. Library behaviour

- Ids are filenames (`Artist - Title.mp3`). **Retagging changes the id**, which
  is why the imported order is re-resolved on every request and why
  `artist-aliases.ts` exists.
- `order.ts` matching, most specific first, each step requiring an unambiguous
  hit: exact `artist - title` → exact title → version-stripped title → artist
  variants (multi-credit splits, CJK transliteration, aliases) → containment
  with artist agreement. Multiple files can normalise to the same key, so the
  index holds every candidate, not one per key.
- Version noise is stripped only from **trailing** `- …` segments and bracketed
  groups. Global word removal destroys real titles such as "Live and Let Die".
- `updateTrack` preserves omitted fields. Writing `undefined` once wiped years
  off 198 tracks during a bulk sweep — do not regress this.
- Duplicate detection uses **duration equality to the microsecond**, not audio
  fingerprints: different encodings always differ, so fingerprints are useless,
  while microsecond-identical duration is proof of the same master. This is why
  the two genuine variants were kept (邓丽君 我只在乎你 254 s vs 270 s; Queen
  I Want to Break Free 263 s vs 271 s).

---

## 7. PWA and lock-screen playback

Phone behaviour depends on two independent pieces; getting one right without the
other leaves the app unusable on a phone.

### Service worker (`public/sw.js`)

It caches **only the app shell**. The exclusions are deliberate, not defensive
padding:

- **Anything with a `Range` header is skipped.** Audio is streamed in byte
  ranges; a cached `206` would break seeking and resume.
- **`/api/` is skipped.** The library is per-user and changes on every download.
- **`audio`/`video` destinations are skipped**, which also covers the media
  stream.

Navigations are network-first so a deploy is picked up on the next load, falling
back to the cached shell when offline. Static assets are
stale-while-revalidate. The worker is registered in **production only** —
`components/PwaSetup.tsx` — because in `next dev` it would serve stale modules
and make hot reload look broken.

### Manifest and icons

`public/manifest.webmanifest` requires real PNGs. Icons are generated from
`app/icon.svg` with `rsvg-convert`:

```bash
rsvg-convert -w 512 -h 512 app/icon.svg -o public/icons/icon-512.png
# maskable needs the art inside a ~78% safe zone on an opaque canvas, because
# Android crops the icon to a circle
magick icon-512.png -resize 400x400 -background '#0A0A0D' \
  -gravity center -extent 512x512 -flatten public/icons/maskable-512.png
```

iOS ignores the manifest's `display`, so `app/layout.tsx` sets
`apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`
(`black-translucent`), and an explicit `apple-touch-icon` link.

### Media Session (`lib/media-session.ts`)

Without this the OS treats the page as a silent tab: nothing on the lock screen,
headset buttons dead, and Android may stop audio when the screen locks.

| Piece | Why it matters |
| --- | --- |
| `setMetadata` | Lock screen shows title/artist/album plus artwork |
| `setPlaybackState` | Tells Android the tab is producing audio, which keeps it alive |
| `setPositionState` | Makes the lock-screen scrubber draggable; throttled to 1/s and skipped when duration is unknown, since the API throws |
| `registerHandlers` | play/pause/prev/next/seek* wired to the same code paths as the UI |

Artwork URLs are made absolute against the origin — the lock screen cannot
resolve a root-relative path. Handlers are removed on unmount so React strict
mode leaves no duplicates.

**When changing playback, verify in a phone-sized viewport.** The mobile shell
(`MobileLibraryHub` / Home shelves) has no `Play <title>` row buttons; the play
affordances are the station and album cards. A desktop selector will silently
find nothing and look like a broken feature.

---

## 8. MCP server

`mcp_server.py` exposes the library to an agent over stdio JSON-RPC (MCP). It is
a thin client: every tool maps to an HTTP call on the local API, so behaviour
stays in one place and the server holds no state of its own.

Start it with `python3 mcp_server.py`; it reads `OTO_BASE_URL` (default
`http://127.0.0.1:3400`) and takes the token from `.settings.json`.

| Tool | Purpose |
| --- | --- |
| `oto_list_songs` | search the library by title/artist/album |
| `oto_search_catalog` | search iTunes for candidates, marking ones already owned |
| `oto_download_song` | enqueue a download by query or URL |
| `oto_download_status` | queue state |
| `oto_playlists` | list / create / delete playlists, add or remove tracks |
| `oto_lyrics` | time-synced or plain lyrics |
| `oto_library_stats` | how many tracks lack genre / album / year / track number |
| `oto_find_duplicates` | check a list of 'Artist - Title' before downloading |
| `oto_enrich_metadata` | fill missing metadata; `infer` uses library evidence only |
| `oto_set_order` | read, replace, or clear the display order |

**`oto_enrich_metadata` is a dry run unless `apply: true`.** A tool call should
not silently rewrite ID3 tags; the caller opts in explicitly.

Test it without an MCP client — it is newline-delimited JSON-RPC:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"p","version":"1"}}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"oto_library_stats","arguments":{}}}' \
  | python3 mcp_server.py
```

---

## 9. Scripts

| Script | Purpose |
| --- | --- |
| `qr.sh` | print QR + tokenised URLs (Tailscale, LAN, loopback) |
| `bulk-download.py` | download a list, resumable via a state file |
| `import-order.py` | push a Spotify export into `/api/order` |
| `rename-to-chinese.mjs` | romanised → Chinese artist names (dry-run by default) |
| `build-alias-map.mjs` | rebuild `.cache/artist-aliases.json` from export + library |
| `merge-duplicates.mjs` | merge microsecond-identical durations only |
| `ui-smoke.mjs` | Playwright smoke test of the three-pane shell |

`scripts/_local/` holds one-off diagnostics and is git-ignored.

---

## 10. Verification

Run these before claiming a change works:

```bash
npx tsc --noEmit                    # types
npx eslint .                        # must be 0 problems
npx tsx --test tests/*.test.ts      # 42 tests
systemctl --user stop oto-music && npm run build && systemctl --user start oto-music
curl -s -o /dev/null -w '%{http_code}\n' localhost:3400/api/health   # 200
```

For UI changes, verify behaviour rather than appearance — this environment
cannot display screenshots:

```bash
cd /tmp/shots && node ui-smoke.mjs 'http://127.0.0.1:3400/?key=<TOKEN>'
```

It reports sidebar visibility, row counts per view, whether an `<audio>` element
appears after clicking play, and console errors.

For PWA and lock-screen work, run the same probe at a phone viewport with touch
and a mobile UA, and assert on `navigator.mediaSession` rather than on the UI:

```js
await page.evaluate(() => ({
  state: navigator.mediaSession.playbackState,
  title: navigator.mediaSession.metadata?.title,
  artwork: navigator.mediaSession.metadata?.artwork?.length,
}));
```

Expected while a track plays: `state: "playing"`, a non-null title, at least one
artwork entry, and one registered service worker.

---

## 11. Current state (2026-12)

| Metric | Value |
| --- | --- |
| Tracks | 1205 (8.0 GB) |
| Spotify export coverage | 1121 / 1125 unique = 99.6 % |
| Missing genre | 5.2 % |
| Missing album | 3.3 % |
| Missing year | 1.3 % |
| Tests | 42 passing |
| Lint | 0 problems |

The 4 uncovered export tracks are not missing files — they exist as different
versions (`Sunset Road 2.0`, `囚鳥 Jailbird`, a `Medley` of 有誰共鳴, a `Live`
take of 和你在一起).

Known gaps: ~63 tracks have no genre and ~40 no album. These are catalogue blind
spots (independent artists absent from every provider), not pipeline bugs.

---

## 12. Pitfalls learned the hard way

| Symptom | Cause |
| --- | --- |
| Downloads "succeed" instantly, no file | `--print` implied `--simulate` |
| Progress stuck at 0 % | progress on stderr split on `\n` only |
| Years vanish after enrich | `updateTrack` wrote `undefined` over existing values |
| Enrich never finishes | one full library rescan per track (O(n²)) |
| Genre never supplied by Deezer | `/search` omits it; album detail required |
| Every track shows the reissue year | year picked from the winner, not the earliest |
| Romanised artists reappear after restart | aliases were in memory only |
| Build fails with `pages-manifest.json` | built while the service was running |
| Manifest icon 404, install prompt never appears | icon referenced a path that was not in `public/` |
| Seeking jumps back after reload | service worker cached a `206` audio response |
| Lock screen shows nothing | Media Session metadata never set |
| Audio dies when the phone screen locks | `playbackState` not published |
| "Play button missing" on a phone | mobile shell uses cards, not `Play <title>` rows |
| Download "succeeds" but it is a different song | no content validation; duration not passed |
| Validator never fires | gate placed in the wrong function's return |
| Every source rejected, no useful message | rejection not distinguished from a download error |

---

## 13. Conventions

- TypeScript, strict. Imports are extensionless (Next resolves TS directly).
- API handlers go through `withAuth` (`src/core/api.ts`) for token checks and
  uniform `{ ok, data }` / `{ ok, error }` envelopes.
- All filesystem access goes through `src/core/path-guard.ts`; never build a
  path by concatenation.
- Binaries are resolved with `src/core/binaries.ts` (`PATH`, then
  `YTDLP_PATH` / `FFMPEG_PATH`); no absolute paths are hard-coded.
- Storage goes through `StorageDriver` (`src/storage/`) so an R2/S3 backend is a
  config change, not a refactor.
- UI must follow `design/design.md`; tokens come from `design/tokens.css`, and
  raw hex values or arbitrary pixel gaps are not acceptable in components.
- Commits: conventional prefix, explain *why* in the body, and note any
  verification performed.
