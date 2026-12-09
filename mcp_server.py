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
    {
        "name": "oto_library_stats",
        "description": "Library health: track count, and how many lack genre / album / year / track number.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "oto_find_duplicates",
        "description": "Check whether tracks already exist in the library before downloading them.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "queries": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "One or more 'Artist - Title' strings",
                }
            },
            "required": ["queries"],
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_enrich_metadata",
        "description": "Fill missing genre/album/year for one track, or run a sweep. Use infer=true to fill genres from album/artist evidence already in the library (no network).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "filename": {"type": "string", "description": "One track, e.g. 'Artist - Title.mp3'"},
                "all": {"type": "boolean", "description": "Sweep every track that is missing metadata"},
                "infer": {"type": "boolean", "description": "Infer genres from library evidence only, no network calls"},
                "limit": {"type": "integer", "description": "Cap the sweep size"},
                "apply": {"type": "boolean", "description": "Actually write the tags (default false = dry run)"},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_set_order",
        "description": "Read or replace the library display order. Pass entries to import a source playlist order; pass clear=true to restore the default.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["get", "set", "clear"]},
                "source": {"type": "string", "description": "Label for the imported list"},
                "entries": {
                    "type": "array",
                    "description": "Ordered list; each item needs title and artist",
                    "items": {
                        "type": "object",
                        "properties": {
                            "title": {"type": "string"},
                            "artist": {"type": "string"},
                        },
                        "required": ["title"],
                    },
                },
            },
            "required": ["action"],
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_now_playing",
        "description": "What is currently playing, and whether any player is connected.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
    {
        "name": "oto_playback_control",
        "description": "Control playback on a connected OTO Music player (browser/app). The command is broadcast over SSE; check 'clients' in the response to see whether anything was listening.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["play", "pause", "toggle", "next", "previous", "seek", "volume", "stop"],
                },
                "id": {"type": "string", "description": "Track id to play (action=play)"},
                "position": {"type": "number", "description": "Seconds (action=seek)"},
                "volume": {"type": "number", "description": "0..1 (action=volume)"},
            },
            "required": ["action"],
            "additionalProperties": False,
        },
    },
    {
        "name": "oto_devices",
        "description": "List connected OTO Music devices and which one is producing audio. Pass transfer_to to move playback to another device.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "transfer_to": {"type": "string", "description": "Device id to become the player"},
            },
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

    if name == "oto_library_stats":
        err, raw = api_call("/api/songs")
        if err:
            return True, raw
        songs = (json.loads(raw).get("data", {}) or {}).get("songs", [])
        total = len(songs)
        if total == 0:
            return False, json.dumps({"total": 0}, ensure_ascii=False)

        def missing(pred):
            return sum(1 for s in songs if pred(s))

        stats = {
            "total": total,
            "missingGenre": missing(lambda s: not s.get("genre")),
            "missingAlbum": missing(lambda s: not s.get("album") or s.get("album") == "Unknown Album"),
            "missingYear": missing(lambda s: not s.get("year")),
            "missingTrackNumber": missing(lambda s: not s.get("trackNumber")),
            "distinctArtists": len({s.get("artist") for s in songs}),
            "distinctAlbums": len({s.get("album") for s in songs if s.get("album") and s.get("album") != "Unknown Album"}),
        }
        return False, json.dumps(stats, ensure_ascii=False, indent=2)

    if name == "oto_find_duplicates":
        queries = args.get("queries") or []
        if not isinstance(queries, list) or not queries:
            return True, "queries must be a non-empty array"
        return api_call("/api/duplicates", method="POST", body={"queries": queries})

    if name == "oto_enrich_metadata":
        # Dry run by default: a tool call should not silently rewrite tags.
        body = {"apply": bool(args.get("apply", False)), "fillGapsOnly": True}
        if args.get("infer"):
            body = {"infer": True}
        elif args.get("all"):
            body["all"] = True
            if args.get("limit"):
                body["limit"] = int(args["limit"])
        elif args.get("filename"):
            body["filename"] = args["filename"]
        else:
            return True, "provide filename, all=true, or infer=true"
        return api_call("/api/enrich", method="POST", body=body)

    if name == "oto_set_order":
        action = args.get("action", "get")
        if action == "get":
            return api_call("/api/order")
        if action == "clear":
            return api_call("/api/order", method="DELETE")
        entries = args.get("entries") or []
        if not isinstance(entries, list) or not entries:
            return True, "entries is required for action=set"
        return api_call(
            "/api/order",
            method="POST",
            body={"source": args.get("source") or "mcp", "entries": entries},
        )

    if name == "oto_now_playing":
        return api_call("/api/player/state")

    if name == "oto_playback_control":
        body = {"action": args.get("action")}
        for key in ("id", "position", "volume"):
            if args.get(key) is not None:
                body[key] = args[key]
        return api_call("/api/player/control", method="POST", body=body)

    if name == "oto_devices":
        target = args.get("transfer_to")
        if target:
            return api_call("/api/player/devices", method="POST", body={"id": target, "action": "transfer"})
        return api_call("/api/player/devices")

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
