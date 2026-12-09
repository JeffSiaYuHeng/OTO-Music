# OTO Music

Self-hosted music node: search → download → tag → stream. Rewrite of the legacy
Flask `retro-walkman-music` app as a Next.js (App Router) + Tailwind application.

## Features

| Area | Behaviour |
| --- | --- |
| Download | YouTube / Spotify URL or `Artist - Title` text, resolved through `yt-dlp` |
| Duplicate guard | Case/punctuation-insensitive match before anything is downloaded |
| Tagging | ID3 title/artist/album/track/year/genre + embedded artwork |
| Metadata | iTunes → Deezer → MusicBrainz (+ Cover Art Archive), scored on title, artist and duration, cached for 24 h |
| Library | Server-side catalog scan, per-track edit, delete, enrich |
| Upload | Bring your own audio + optional cover |
| Player | Floating play bar: seek, prev/next, repeat, volume |
| Layout | Three-pane Apple Music shell: sidebar, track table, now-playing rail |
| Playlists | Name → song-id map stored beside the catalog |
| Auth | Token for every write endpoint; cookie issued from `?key=` |
| Storage | `StorageDriver` abstraction — local disk today, R2/S3 by config |
| Jobs | Bounded download queue with live progress, speed and ETA |

## Quick start

```bash
npm install
cp .env.example .env.local     # optional
npm run dev                    # http://localhost:3400
```

Requirements: Node 20+, `yt-dlp` and `ffmpeg` on `PATH` (or set `YTDLP_PATH` /
`FFMPEG_PATH`).

On first boot a token is generated into `.settings.json` and printed to the log.
Visit `/api/health` to confirm the token, binaries and catalog status.

## Layout

```
app/                 Next.js App Router — pages + API route handlers
components/          Client UI (player, library grid, download/upload panels)
lib/                 Browser-side helpers (fetch envelope, formatting)
src/core/            Config, settings, auth, path guards, binary resolution
src/providers/       Metadata providers behind one interface
src/download/        yt-dlp wrapper, ID3 tagger, pipeline, job manager
src/library/         Catalog scan, duplicates, edit, upload, enrich
src/storage/         StorageDriver abstraction (local now, R2 later)
deploy/              Dockerfile, compose, systemd unit
tests/               Unit tests (tsx --test)
legacy/              The original Flask app, kept for reference
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Public liveness: binaries, catalog size, queue depth |
| `GET` | `/api/songs` | Read catalog (`?refresh=1` rescans disk) |
| `POST` | `/api/catalog` | Force catalog regeneration |
| `POST` | `/api/download` | Queue a download (`{ query, force? }`) |
| `GET` | `/api/tasks` | List tasks + queue counters |
| `DELETE` | `/api/tasks` | Clear finished tasks |
| `GET` | `/api/tasks/:id` | Single task status |
| `DELETE` | `/api/tasks/:id` | Cancel a queued task |
| `POST` | `/api/duplicates` | `{ queries }` → duplicate matches |
| `POST` | `/api/edit` | Rename + retag a track |
| `POST` | `/api/delete` | Delete a track and its cover |
| `POST` | `/api/enrich` | Look up / apply metadata (`all: true` for bulk) |
| `GET/PUT` | `/api/playlists` | Read/replace the playlist map |
| `POST` | `/api/upload` | multipart audio (+ optional cover) |
| `GET` | `/api/media/*` | Range-capable audio/cover streaming |
| `GET/POST` | `/api/settings` | Read/update non-secret settings |

All write endpoints require the token via `X-OTO-Key`, `Authorization: Bearer`,
`?key=` or the `oto_key` cookie.

## Deploy

**systemd (user unit, no sudo, survives reboot)**

```bash
mkdir -p ~/.config/systemd/user
cp deploy/oto-music.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now oto-music
```

`ExecStart` points at the mise npm shim because systemd does not read shell
profiles. Logs: `journalctl --user -u oto-music -f`.

**Docker**

```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

**QR access**

```bash
./scripts/qr.sh              # QR for Tailscale + LAN, with token
./scripts/qr.sh --no-token   # URLs only
```

## Importing a playlist order

```bash
python3 scripts/import-order.py spotify-liked-songs.json
```

The library then renders in that order. Matching is re-resolved on every
request, so retagging a track (which changes its filename) does not break the
order. Unmatched entries are reported instead of silently dropped.

## Migration notes

- Media no longer lives in git: `data/songs/` is ignored. The catalog is
  `.cache/catalog.json`, served through `/api/media/*` instead of jsDelivr
  (jsDelivr cannot serve private repositories).
- All Windows-specific absolute paths are gone; binaries are resolved from
  `PATH` or `YTDLP_PATH` / `FFMPEG_PATH`.
