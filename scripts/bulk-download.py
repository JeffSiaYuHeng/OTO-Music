#!/usr/bin/env python3
"""Bulk-download a Spotify-liked-songs list into OTO Music.

Reads /tmp/todo.json (list of {title, artist, album, duration, query}),
submits each to the local OTO Music API, waits for completion, and writes a
JSONL progress log plus a final summary. Safe to re-run: tracks already in the
library are skipped, and a state file records what has been attempted.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

BASE = os.environ.get("OTO_BASE_URL", "http://127.0.0.1:3400")
SETTINGS = "/home/jsyh/OTO-Music/.settings.json"
TODO_PATH = os.environ.get("OTO_TODO", "/tmp/todo.json")
STATE_PATH = os.environ.get("OTO_STATE", "/tmp/bulk-state.json")
LOG_PATH = os.environ.get("OTO_LOG", "/tmp/bulk-log.jsonl")

MAX_INFLIGHT = int(os.environ.get("OTO_INFLIGHT", "3"))
TASK_TIMEOUT = int(os.environ.get("OTO_TASK_TIMEOUT", "300"))
LIMIT = int(os.environ.get("OTO_LIMIT", "0"))  # 0 = all

# Failures with these markers are transient: YouTube rate limits a shared IP,
# a server restart drops in-flight jobs, or a download simply ran long.
RECOVERABLE = ("Sign in to confirm", "task lost", "timeout")


def token() -> str:
    try:
        with open(SETTINGS, encoding="utf-8") as fh:
            return json.load(fh).get("accessToken", "")
    except Exception:
        return ""


TOKEN = token()


def call(path: str, method: str = "GET", body: dict | None = None, timeout: int = 30):
    url = f"{BASE}{path}"
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"}
    if TOKEN:
        headers["Authorization"] = f"Bearer {TOKEN}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode())


def norm(value: str) -> str:
    text = unicodedata.normalize("NFKD", str(value).lower())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"[^\w\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def library_keys() -> set[str]:
    songs = call("/api/songs?refresh=1", timeout=180)["data"]["songs"]
    return {norm(f"{s['artist']} - {s['title']}") for s in songs}


def load_state() -> dict:
    try:
        with open(STATE_PATH, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return {"done": {}, "failed": {}}


def save_state(state: dict) -> None:
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(state, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, STATE_PATH)


def log(entry: dict) -> None:
    with open(LOG_PATH, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")


def submit(item: dict) -> dict | None:
    """Queue a download. Returns the task, or None if it is a duplicate."""
    payload = {"query": item["query"], "force": True}
    result = call("/api/download", "POST", payload, timeout=45)["data"]
    return result.get("task")


def status(task_id: str) -> dict:
    return call(f"/api/tasks/{task_id}", timeout=20)["data"]


def main() -> int:
    with open(TODO_PATH, encoding="utf-8") as fh:
        todo = json.load(fh)
    if LIMIT:
        todo = todo[:LIMIT]

    state = load_state()
    have = library_keys()
    print(f"library has {len(have)} tracks", flush=True)

    pending: list[dict] = []
    skipped = 0
    for item in todo:
        key = norm(f"{item['artist']} - {item['title']}")
        if key in have or key in state["done"]:
            skipped += 1
            continue
        if key in state["failed"]:
            skipped += 1
            continue
        pending.append(item)

    print(f"to process: {len(pending)} (skipped {skipped})", flush=True)

    inflight: dict[str, dict] = {}
    started = time.time()
    index = 0
    processed = 0
    ok = 0
    failed = 0

    while index < len(pending) or inflight:
        while index < len(pending) and len(inflight) < MAX_INFLIGHT:
            item = pending[index]
            index += 1
            try:
                task = submit(item)
            except Exception as exc:  # noqa: BLE001
                key = norm(f"{item['artist']} - {item['title']}")
                state["failed"][key] = str(exc)[:200]
                failed += 1
                processed += 1
                log({"event": "submit_failed", "query": item["query"], "error": str(exc)[:200]})
                print(f"[{processed}] SUBMIT FAIL {item['query']} :: {exc}", flush=True)
                continue

            if not task:
                # Duplicate guard fired despite force=True; treat as done.
                key = norm(f"{item['artist']} - {item['title']}")
                state["done"][key] = item["query"]
                processed += 1
                ok += 1
                log({"event": "duplicate", "query": item["query"]})
                continue

            inflight[task["id"]] = {"item": item, "started": time.time()}
            log({"event": "queued", "query": item["query"], "task": task["id"]})

        time.sleep(2)

        for task_id in list(inflight):
            entry = inflight[task_id]
            try:
                st = status(task_id)
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    # The server keeps its task table in memory, so a restart
                    # erases in-flight jobs. Release the slot so the item can be
                    # retried in a later pass instead of stalling forever.
                    inflight.pop(task_id)
                    item = entry["item"]
                    key = norm(f"{item['artist']} - {item['title']}")
                    state["failed"][key] = "task lost (server restart)"
                    save_state(state)
                    log({"event": "lost", "query": item["query"], "task": task_id})
                    print(f"LOST {item['query']} :: server restarted", flush=True)
                continue
            except Exception:
                continue

            item = entry["item"]
            key = norm(f"{item['artist']} - {item['title']}")

            if st["status"] in ("done", "error", "cancelled"):
                inflight.pop(task_id)
                processed += 1
                if st["status"] == "done":
                    ok += 1
                    state["done"][key] = st.get("filename") or item["query"]
                    log({"event": "done", "query": item["query"], "filename": st.get("filename")})
                    print(f"[{processed}] ok   {item['query']} -> {st.get('filename')}", flush=True)
                else:
                    failed += 1
                    state["failed"][key] = (st.get("error") or st["status"])[:200]
                    log({"event": "failed", "query": item["query"], "error": st.get("error")})
                    print(f"[{processed}] FAIL {item['query']} :: {st.get('error')}", flush=True)
                save_state(state)
            elif time.time() - entry["started"] > TASK_TIMEOUT:
                inflight.pop(task_id)
                processed += 1
                failed += 1
                state["failed"][key] = "timeout"
                save_state(state)
                log({"event": "timeout", "query": item["query"]})
                print(f"[{processed}] TIMEOUT {item['query']}", flush=True)

        if processed and processed % 25 == 0:
            elapsed = time.time() - started
            rate = processed / elapsed * 60 if elapsed else 0
            remaining = len(pending) - processed
            eta = remaining / rate if rate else 0
            print(
                f"--- {processed}/{len(pending)} | ok={ok} failed={failed} | "
                f"{rate:.1f}/min | eta {eta:.0f} min ---",
                flush=True,
            )

    save_state(state)

    retryable = {
        key: value
        for key, value in state["failed"].items()
        if any(marker in value for marker in RECOVERABLE)
    }
    if retryable:
        print(
            f"\n{len(retryable)} recoverable failures remain "
            f"(bot-check / lost / timeout). Re-run this script to retry them.",
            flush=True,
        )

    print(f"\nDONE ok={ok} failed={failed} processed={processed}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
