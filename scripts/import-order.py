#!/usr/bin/env python3
"""Push a Spotify liked-songs export into OTO Music as the library order.

Usage:
    python3 scripts/import-order.py spotify-liked-songs.json [--dry-run]

The JSON is expected to look like:
    {"source": "...", "tracks": [{"title": ..., "artists": [...], "spotify_id": ...}]}

The script POSTs the list to /api/order, which matches it against the library
and persists the resulting order. Unmatched entries are reported so gaps are
visible rather than silently dropped.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request

BASE = os.environ.get("OTO_BASE_URL", "http://127.0.0.1:3400")
SETTINGS = os.environ.get("OTO_SETTINGS", "/home/jsyh/OTO-Music/.settings.json")


def token() -> str:
    try:
        with open(SETTINGS, encoding="utf-8") as fh:
            return json.load(fh).get("accessToken", "")
    except Exception:
        return ""


def api(path: str, method: str = "GET", body: dict | None = None, timeout: int = 180):
    data = json.dumps(body, ensure_ascii=False).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    tok = token()
    if tok:
        headers["Authorization"] = f"Bearer {tok}"
    req = urllib.request.Request(f"{BASE}{path}", data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode())


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2

    path = sys.argv[1]
    dry_run = "--dry-run" in sys.argv

    with open(path, encoding="utf-8") as fh:
        payload = json.load(fh)

    tracks = payload.get("tracks") if isinstance(payload, dict) else payload
    if not isinstance(tracks, list):
        print("error: expected a list of tracks", file=sys.stderr)
        return 1

    source = payload.get("source", "spotify") if isinstance(payload, dict) else "spotify"

    entries = []
    for track in tracks:
        title = (track.get("title") or track.get("name") or "").strip()
        artists = track.get("artists") or []
        if isinstance(artists, list):
            artist = ", ".join(str(a) for a in artists if a)
        else:
            artist = str(artists or track.get("artist") or "")
        if not title:
            continue
        entries.append(
            {
                "title": title,
                "artist": artist.strip(),
                "spotifyId": track.get("spotify_id") or track.get("id"),
            }
        )

    print(f"source      : {source}")
    print(f"tracks read : {len(tracks)}")
    print(f"entries     : {len(entries)}")

    if dry_run:
        print("\n--dry-run: not sending")
        for entry in entries[:5]:
            print(f"  {entry['artist']} - {entry['title']}")
        return 0

    result = api("/api/order", "POST", {"source": source, "entries": entries})["data"]
    print(f"\nmatched     : {result['matched']} / {result['total']}")
    print(f"unmatched   : {len(result['unmatched'])}")

    if result["unmatched"]:
        print("\nfirst 20 unmatched:")
        for item in result["unmatched"][:20]:
            print(f"  {item['artist']} - {item['title']}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
