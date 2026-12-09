#!/usr/bin/env python3
"""Minimal stdio MCP server for OTO Music (http://127.0.0.1:3400)."""

import json
import os
import sys
import urllib.parse
import urllib.request

BASE_URL = os.environ.get("OTO_BASE_URL", "http://127.0.0.1:3400")
SETTINGS_PATH = "/home/jsyh/OTO-Music/.settings.json"


def get_token():
    try:
        with open(SETTINGS_PATH, "r", encoding="utf-8") as f:
            return json.load(f).get("accessToken") or ""
    except Exception:
        return ""


def api_call(path, method="GET", body=None, timeout=15):
    url = f"{BASE_URL}{path}"
    headers = {"Content-Type": "application/json"}
    tok = get_token()
    if tok:
        headers["Authorization"] = f"Bearer {tok}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return False, r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return True, f"HTTP {e.code}: {e.read().decode('utf-8', errors='ignore')}"
    except Exception as e:
        return True, str(e)


TOOLS = [
    {
        "name": "oto_list_songs",
        "description": "Search or list songs in the local OTO Music library.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Optional filter by title, artist, or album"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_search_catalog",
        "description": "Search iTunes catalog for songs to download (includes cover art, duration, and whether already in library).",
        "inputSchema": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_download_song",
        "description": "Enqueue a song download by search query (e.g. Artist - Title) or URL (YouTube/Spotify/etc.).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "force": {"type": "boolean"},
            },
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_download_status",
        "description": "List active and recent download tasks in OTO Music.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "oto_playlists",
        "description": "List playlists, create a playlist, or add/remove a song in a playlist.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["list", "create", "add_song", "remove_song", "delete"]},
                "name": {"type": "string", "description": "Playlist name"},
                "song_id": {"type": "string", "description": "Song ID (for add_song / remove_song)"},
            },
            "required": ["action"],
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_lyrics",
        "description": "Fetch time-synced or plain lyrics for a song via LRCLIB / NetEase.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "artist": {"type": "string"},
                "duration": {"type": "number"},
            },
            "required": ["title"],
            "additionalProperties": False,
        },
    },
]


def handle_tool(name, args):
    if name == "oto_list_songs":
        err, raw = api_call("/api/songs")
        if err:
            return True, raw
        parsed = json.loads(raw)
        data_obj = parsed.get("data", parsed) if isinstance(parsed, dict) else {}
        songs = data_obj.get("songs", []) if isinstance(data_obj, dict) else []
        q = (args.get("query") or "").strip().lower()
        if q:
            songs = [s for s in songs if q in f"{s.get('title','')} {s.get('artist','')} {s.get('album','')}".lower()]
        limit = int(args.get("limit") or 30)
        trimmed = [{"id": s.get("id"), "title": s.get("title"), "artist": s.get("artist"), "album": s.get("album"), "duration": s.get("duration")} for s in songs[:limit]]
        return False, json.dumps({"total": len(songs), "songs": trimmed}, ensure_ascii=False)

    if name == "oto_search_catalog":
        q = urllib.parse.quote(args.get("query") or "")
        return api_call(f"/api/search?q={q}")

    if name == "oto_download_song":
        return api_call("/api/download", method="POST", body={"query": args.get("query"), "force": bool(args.get("force", False))})

    if name == "oto_download_status":
        return api_call("/api/tasks")

    if name == "oto_playlists":
        action = args.get("action", "list")
        err, raw = api_call("/api/playlists")
        if err:
            return True, raw
        parsed = json.loads(raw)
        pl = parsed.get("data", parsed) if isinstance(parsed, dict) else {}
        if action == "list":
            return False, json.dumps(pl, ensure_ascii=False)
        pname = (args.get("name") or "").strip()
        if not pname:
            return True, "Playlist name is required"
        if action == "create":
            pl.setdefault(pname, [])
        elif action == "delete":
            pl.pop(pname, None)
        elif action == "add_song":
            sid = (args.get("song_id") or "").strip()
            if not sid:
                return True, "song_id is required"
            arr = pl.setdefault(pname, [])
            if sid not in arr:
                arr.append(sid)
        elif action == "remove_song":
            sid = (args.get("song_id") or "").strip()
            if pname in pl and sid in pl[pname]:
                pl[pname] = [x for x in pl[pname] if x != sid]
        return api_call("/api/playlists", method="PUT", body=pl)

    if name == "oto_lyrics":
        params = urllib.parse.urlencode({
            "title": args.get("title") or "",
            "artist": args.get("artist") or "",
            "duration": args.get("duration") or 0,
        })
        return api_call(f"/api/lyrics?{params}")

    return True, f"Unknown tool: {name}"


def send(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception:
            continue
        method = msg.get("method")
        mid = msg.get("id")
        params = msg.get("params") or {}
        if mid is None:
            continue
        if method == "initialize":
            send({
                "jsonrpc": "2.0",
                "id": mid,
                "result": {
                    "protocolVersion": params.get("protocolVersion") or "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "oto-music", "version": "1.0.0"},
                },
            })
        elif method == "ping":
            send({"jsonrpc": "2.0", "id": mid, "result": {}})
        elif method == "tools/list":
            send({"jsonrpc": "2.0", "id": mid, "result": {"tools": TOOLS}})
        elif method == "tools/call":
            is_err, text = handle_tool(params.get("name"), params.get("arguments") or {})
            send({
                "jsonrpc": "2.0",
                "id": mid,
                "result": {"content": [{"type": "text", "text": text}], "isError": is_err},
            })
        else:
            send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Method not found: {method}"}})


if __name__ == "__main__":
    main()
