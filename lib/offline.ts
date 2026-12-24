"use client";

import { useEffect, useState } from "react";
import { getAccessKey } from "./client";
import type { Song } from "@/components/types";

const DB_NAME = "oto-offline-db";
const DB_VERSION = 1;
const STORE_SNAPSHOTS = "snapshots";
const STORE_TRACKS = "tracks";

export const AUDIO_CACHE_NAME = "oto-offline-audio-v1";
export const META_CACHE_NAME = "oto-offline-meta-v1";

const AUTO_CACHE_KEY = "oto.autoOfflineCache";
const AUTO_CACHE_LIMIT = 25;
const BATCH_CONCURRENCY = 2;

export interface OfflineTrackEntry {
  id: string;
  srcPath: string;
  coverPath: string;
  sizeBytes: number;
  pinned: boolean;
  cachedAt: number;
  lastPlayedAt: number;
}

export interface LibrarySnapshot {
  key: "library";
  songs: Song[];
  playlists: Record<string, string[]>;
  syncedAt: number;
}

export interface OfflineStats {
  pinnedCount: number;
  autoCount: number;
  totalBytes: number;
  pinnedBytes: number;
  autoBytes: number;
  quotaBytes: number | null;
  persisted: boolean;
}

export interface OfflineState {
  ready: boolean;
  isOnline: boolean;
  autoCacheEnabled: boolean;
  pinnedIds: Set<string>;
  cachedIds: Set<string>;
  downloadingIds: Set<string>;
  batchProgress: { done: number; total: number } | null;
  stats: OfflineStats;
}

type Listener = (state: OfflineState) => void;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_TRACKS)) {
        db.createObjectStore(STORE_TRACKS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

async function idbGetAllTracks(): Promise<OfflineTrackEntry[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, "readonly");
    const req = tx.objectStore(STORE_TRACKS).getAll();
    req.onsuccess = () => resolve((req.result as OfflineTrackEntry[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutTrack(entry: OfflineTrackEntry): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, "readwrite");
    tx.objectStore(STORE_TRACKS).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDeleteTrack(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, "readwrite");
    tx.objectStore(STORE_TRACKS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbClearTracks(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TRACKS, "readwrite");
    tx.objectStore(STORE_TRACKS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveLibrarySnapshot(
  songs: Song[],
  playlists: Record<string, string[]>,
  syncedAt: number,
): Promise<void> {
  if (typeof window === "undefined" || songs.length === 0) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
      const snap: LibrarySnapshot = { key: "library", songs, playlists, syncedAt };
      tx.objectStore(STORE_SNAPSHOTS).put(snap);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // non-fatal
  }
}

export async function loadLibrarySnapshot(): Promise<LibrarySnapshot | null> {
  if (typeof window === "undefined") return null;
  try {
    const db = await openDb();
    return await new Promise<LibrarySnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
      const req = tx.objectStore(STORE_SNAPSHOTS).get("library");
      req.onsuccess = () => resolve((req.result as LibrarySnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

function toPathname(urlOrPath: string): string {
  if (!urlOrPath || typeof window === "undefined") return "";
  try {
    return new URL(urlOrPath, window.location.origin).pathname;
  } catch {
    return urlOrPath.split("?")[0] ?? "";
  }
}

export class OfflineManager {
  private initialized = false;
  private hydratePromise: Promise<void> | null = null;
  private entries = new Map<string, OfflineTrackEntry>();
  private inFlight = new Map<string, Promise<boolean>>();
  private downloading = new Set<string>();
  private cancelledIds = new Set<string>();
  private listeners = new Set<Listener>();
  private persistRequested = false;

  private state: OfflineState = {
    ready: false,
    isOnline: true,
    autoCacheEnabled: true,
    pinnedIds: new Set(),
    cachedIds: new Set(),
    downloadingIds: new Set(),
    batchProgress: null,
    stats: {
      pinnedCount: 0,
      autoCount: 0,
      totalBytes: 0,
      pinnedBytes: 0,
      autoBytes: 0,
      quotaBytes: null,
      persisted: false,
    },
  };

  public init(): void {
    if (this.initialized || typeof window === "undefined") return;
    this.initialized = true;

    let autoEnabled = true;
    try {
      const saved = window.localStorage.getItem(AUTO_CACHE_KEY);
      if (saved === "0") autoEnabled = false;
    } catch {
      // ignore
    }

    this.state = {
      ...this.state,
      isOnline: navigator.onLine,
      autoCacheEnabled: autoEnabled,
    };

    window.addEventListener("online", () => this.emit({ isOnline: true }));
    window.addEventListener("offline", () => this.emit({ isOnline: false }));

    this.hydratePromise = this.hydrateFromDisk();
  }

  private async hydrateFromDisk(): Promise<void> {
    try {
      const rows = await idbGetAllTracks();
      const audioCache = typeof caches !== "undefined" ? await caches.open(AUDIO_CACHE_NAME) : null;
      this.entries.clear();

      for (const row of rows) {
        if (audioCache) {
          const exists = await audioCache.match(`${window.location.origin}${row.srcPath}`);
          if (!exists) {
            void idbDeleteTrack(row.id).catch(() => {});
            continue;
          }
        }
        this.entries.set(row.id, row);
      }
    } catch {
      // ignore
    }

    await this.recomputeAndEmit({ ready: true });
  }

  private async recomputeAndEmit(patch: Partial<OfflineState> = {}): Promise<void> {
    const pinnedIds = new Set<string>();
    const cachedIds = new Set<string>();
    let pinnedCount = 0;
    let autoCount = 0;
    let pinnedBytes = 0;
    let autoBytes = 0;

    for (const entry of this.entries.values()) {
      cachedIds.add(entry.id);
      if (entry.pinned) {
        pinnedIds.add(entry.id);
        pinnedCount += 1;
        pinnedBytes += entry.sizeBytes;
      } else {
        autoCount += 1;
        autoBytes += entry.sizeBytes;
      }
    }

    let quotaBytes: number | null = this.state.stats.quotaBytes;
    let persisted = this.state.stats.persisted;
    if (typeof navigator !== "undefined" && navigator.storage) {
      try {
        if (typeof navigator.storage.estimate === "function") {
          const est = await navigator.storage.estimate();
          if (typeof est.quota === "number") quotaBytes = est.quota;
        }
        if (typeof navigator.storage.persisted === "function") {
          persisted = await navigator.storage.persisted();
        }
      } catch {
        // ignore
      }
    }

    this.emit({
      ...patch,
      pinnedIds,
      cachedIds,
      downloadingIds: new Set(this.downloading),
      stats: {
        pinnedCount,
        autoCount,
        totalBytes: pinnedBytes + autoBytes,
        pinnedBytes,
        autoBytes,
        quotaBytes,
        persisted,
      },
    });
  }

  private emit(patch: Partial<OfflineState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public getSnapshot(): OfflineState {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.init();
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setAutoCacheEnabled(enabled: boolean): void {
    try {
      window.localStorage.setItem(AUTO_CACHE_KEY, enabled ? "1" : "0");
    } catch {
      // ignore
    }
    this.emit({ autoCacheEnabled: enabled });
    if (!enabled) {
      void this.clearAllOffline();
    }
  }

  private async requestPersistentStorage(): Promise<void> {
    if (this.persistRequested || typeof navigator === "undefined") return;
    this.persistRequested = true;
    try {
      if (navigator.storage && typeof navigator.storage.persist === "function") {
        await navigator.storage.persist();
      }
    } catch {
      // ignore
    }
  }

  /**
   * Download & store full audio + thumbnails + synced lyrics for a song.
   */
  public async cacheSong(song: Song, pin: boolean): Promise<boolean> {
    if (typeof window === "undefined" || typeof caches === "undefined") return false;
    this.init();
    this.cancelledIds.delete(song.id);

    const existing = this.entries.get(song.id);
    if (existing) {
      const updated: OfflineTrackEntry = {
        ...existing,
        pinned: existing.pinned || pin,
        lastPlayedAt: Date.now(),
      };
      this.entries.set(song.id, updated);
      await idbPutTrack(updated).catch(() => {});
      if (pin) await this.requestPersistentStorage();
      await this.recomputeAndEmit();
      return true;
    }

    if (!navigator.onLine) return false;

    const activeJob = this.inFlight.get(song.id);
    if (activeJob) {
      const ok = await activeJob;
      if (ok && pin) {
        const after = this.entries.get(song.id);
        if (after && !after.pinned) {
          after.pinned = true;
          await idbPutTrack(after).catch(() => {});
          await this.recomputeAndEmit();
        }
      }
      return ok;
    }

    if (pin) void this.requestPersistentStorage();

    const job = (async (): Promise<boolean> => {
      this.downloading.add(song.id);
      this.emit({ downloadingIds: new Set(this.downloading) });

      try {
        const key = getAccessKey();
        const headers: HeadersInit | undefined = key ? { "x-oto-key": key } : undefined;
        const srcPath = toPathname(song.src);
        if (!srcPath) return false;

        // 1. Fetch complete 200 OK audio file (bypassing SW via `?_oto_dl=1`)
        const audioRes = await fetch(`${srcPath}?_oto_dl=1`, {
          credentials: "same-origin",
          headers,
          cache: "no-store",
        });
        if (!audioRes.ok) return false;
        const blob = await audioRes.blob();
        if (blob.size < 1024) return false;

        const audioCache = await caches.open(AUDIO_CACHE_NAME);
        await audioCache.put(
          `${window.location.origin}${srcPath}`,
          new Response(blob, {
            status: 200,
            headers: {
              "Content-Type": audioRes.headers.get("content-type") || "audio/mpeg",
              "Content-Length": String(blob.size),
            },
          }),
        );

        // 2. Fetch cover thumbnails (160, 320 WebP + 512 JPG for iOS Lock Screen offline) & lyrics
        const metaCache = await caches.open(META_CACHE_NAME);
        const coverPath = toPathname(song.coverUrl);

        const sidecarTasks: Promise<unknown>[] = [];
        if (coverPath && coverPath.startsWith("/api/media/")) {
          for (const suffix of ["?w=160", "?w=320", "?w=512&fmt=jpg"]) {
            sidecarTasks.push(
              fetch(`${coverPath}${suffix}&_oto_dl=1`, { credentials: "same-origin", headers })
                .then(async (r) => {
                  if (r.ok) {
                    await metaCache.put(`${window.location.origin}${coverPath}${suffix}`, r);
                  }
                })
                .catch(() => {}),
            );
          }
        }

        const lyricsParams = new URLSearchParams({
          id: song.id,
          title: song.title,
          artist: song.artist || "",
          album: song.album || "",
          duration: String(Math.round(song.duration || 0)),
          _oto_dl: "1",
        });
        sidecarTasks.push(
          fetch(`/api/lyrics?${lyricsParams.toString()}`, { credentials: "same-origin", headers })
            .then(async (r) => {
              if (r.ok) {
                await metaCache.put(
                  `${window.location.origin}/api/lyrics?id=${encodeURIComponent(song.id)}`,
                  r,
                );
              }
            })
            .catch(() => {}),
        );

        await Promise.allSettled(sidecarTasks);

        const now = Date.now();
        const entry: OfflineTrackEntry = {
          id: song.id,
          srcPath,
          coverPath,
          sizeBytes: blob.size,
          pinned: pin,
          cachedAt: now,
          lastPlayedAt: now,
        };

        if (this.cancelledIds.has(song.id)) {
          await this.deleteEntryAssets(song.id, entry, audioCache, metaCache);
          return false;
        }

        this.entries.set(song.id, entry);
        await idbPutTrack(entry);

        if (!pin) {
          await this.evictExcessAutoCache();
        }
        return true;
      } catch {
        return false;
      } finally {
        this.downloading.delete(song.id);
        this.inFlight.delete(song.id);
        await this.recomputeAndEmit();
      }
    })();

    this.inFlight.set(song.id, job);
    return job;
  }

  /**
   * Spotify-style Smart Cache: called once a song has been actively listened to.
   */
  public async autoCacheOnListen(song: Song): Promise<void> {
    this.init();
    const existing = this.entries.get(song.id);
    if (existing) {
      existing.lastPlayedAt = Date.now();
      await idbPutTrack(existing).catch(() => {});
      return;
    }
    if (!this.state.autoCacheEnabled || !navigator.onLine) return;
    await this.cacheSong(song, false);
  }

  private async deleteEntryAssets(
    songId: string,
    entry: Pick<OfflineTrackEntry, "srcPath" | "coverPath">,
    audioCache: Cache | null,
    metaCache: Cache | null,
  ): Promise<void> {
    await idbDeleteTrack(songId).catch(() => {});
    if (typeof window === "undefined") return;
    const origin = window.location.origin;

    if (audioCache && entry.srcPath) {
      await audioCache.delete(`${origin}${entry.srcPath}`).catch(() => {});
    }
    if (metaCache) {
      await metaCache.delete(`${origin}/api/lyrics?id=${encodeURIComponent(songId)}`).catch(() => {});
      if (entry.coverPath && entry.coverPath.startsWith("/api/media/")) {
        for (const suffix of ["?w=160", "?w=320", "?w=512&fmt=jpg"]) {
          await metaCache.delete(`${origin}${entry.coverPath}${suffix}`).catch(() => {});
        }
      }
    }
  }

  private async evictExcessAutoCache(): Promise<void> {
    const unpinned = Array.from(this.entries.values())
      .filter((e) => !e.pinned)
      .sort((a, b) => a.lastPlayedAt - b.lastPlayedAt);

    if (unpinned.length <= AUTO_CACHE_LIMIT) return;

    const toEvict = unpinned.slice(0, unpinned.length - AUTO_CACHE_LIMIT);
    const hasCaches = typeof caches !== "undefined";
    const audioCache = hasCaches ? await caches.open(AUDIO_CACHE_NAME) : null;
    const metaCache = hasCaches ? await caches.open(META_CACHE_NAME) : null;
    for (const item of toEvict) {
      this.entries.delete(item.id);
      await this.deleteEntryAssets(item.id, item, audioCache, metaCache);
    }
  }

  public async removeSong(songId: string): Promise<void> {
    this.cancelledIds.add(songId);
    if (this.hydratePromise) {
      await this.hydratePromise.catch(() => {});
    }
    const entry = this.entries.get(songId);
    if (!entry) return;
    this.entries.delete(songId);

    const hasCaches = typeof caches !== "undefined";
    const audioCache = hasCaches ? await caches.open(AUDIO_CACHE_NAME).catch(() => null) : null;
    const metaCache = hasCaches ? await caches.open(META_CACHE_NAME).catch(() => null) : null;
    await this.deleteEntryAssets(songId, entry, audioCache, metaCache);
    await this.recomputeAndEmit();
  }

  /**
   * Reconcile local offline cache with the authoritative server catalog so
   * tracks deleted from the library never linger in the offline cache view.
   */
  public async pruneMissingSongs(validIds: Set<string>): Promise<number> {
    if (!this.initialized) return 0;
    if (this.hydratePromise) {
      await this.hydratePromise.catch(() => {});
    }

    const stale: [string, OfflineTrackEntry][] = [];
    for (const pair of this.entries.entries()) {
      if (!validIds.has(pair[0])) stale.push(pair);
    }
    if (stale.length === 0) return 0;

    const hasCaches = typeof caches !== "undefined";
    const audioCache = hasCaches ? await caches.open(AUDIO_CACHE_NAME).catch(() => null) : null;
    const metaCache = hasCaches ? await caches.open(META_CACHE_NAME).catch(() => null) : null;

    for (const [id, entry] of stale) {
      this.cancelledIds.add(id);
      this.entries.delete(id);
      await this.deleteEntryAssets(id, entry, audioCache, metaCache);
    }
    await this.recomputeAndEmit();
    return stale.length;
  }

  public async togglePinSong(song: Song): Promise<"pinned" | "removed" | "failed"> {
    const existing = this.entries.get(song.id);
    if (existing?.pinned) {
      await this.removeSong(song.id);
      return "removed";
    }
    const ok = await this.cacheSong(song, true);
    return ok ? "pinned" : "failed";
  }

  public async pinSongs(songs: Song[]): Promise<number> {
    const targets = songs.filter((s) => !this.entries.get(s.id)?.pinned);
    if (targets.length === 0) return 0;

    let done = 0;
    let succeeded = 0;
    const total = targets.length;
    this.emit({ batchProgress: { done: 0, total } });

    let cursor = 0;
    const worker = async () => {
      while (true) {
        const idx = cursor;
        cursor += 1;
        if (idx >= targets.length) return;
        const ok = await this.cacheSong(targets[idx], true);
        if (ok) succeeded += 1;
        done += 1;
        this.emit({ batchProgress: { done, total } });
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(BATCH_CONCURRENCY, targets.length) }, () => worker()),
    );
    this.emit({ batchProgress: null });
    await this.recomputeAndEmit();
    return succeeded;
  }

  public async removeSongs(songs: Song[]): Promise<void> {
    for (const s of songs) {
      if (this.entries.has(s.id)) {
        await this.removeSong(s.id);
      }
    }
  }

  public async clearAutoCache(): Promise<void> {
    const unpinned = Array.from(this.entries.values()).filter((e) => !e.pinned);
    for (const entry of unpinned) {
      await this.removeSong(entry.id);
    }
  }

  public async clearAllOffline(): Promise<void> {
    this.entries.clear();
    await idbClearTracks().catch(() => {});
    if (typeof caches !== "undefined") {
      await Promise.allSettled([
        caches.delete(AUDIO_CACHE_NAME),
        caches.delete(META_CACHE_NAME),
      ]);
    }
    await this.recomputeAndEmit();
  }

  public async wipeOnSignOut(): Promise<void> {
    await this.clearAllOffline();
    try {
      window.localStorage.removeItem("oto.cachedAuthOk");
      const db = await openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
        tx.objectStore(STORE_SNAPSHOTS).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      navigator.serviceWorker?.controller?.postMessage({ type: "CLEAR_OFFLINE_ALL" });
    } catch {
      // ignore
    }
  }
}

export const offlineManager = new OfflineManager();

export function useOffline() {
  const [state, setState] = useState<OfflineState>(() => offlineManager.getSnapshot());

  useEffect(() => {
    return offlineManager.subscribe(setState);
  }, []);

  return {
    ...state,
    cacheSong: (song: Song, pin = true) => offlineManager.cacheSong(song, pin),
    togglePinSong: (song: Song) => offlineManager.togglePinSong(song),
    pinSongs: (songs: Song[]) => offlineManager.pinSongs(songs),
    removeSongs: (songs: Song[]) => offlineManager.removeSongs(songs),
    removeSong: (id: string) => offlineManager.removeSong(id),
    setAutoCacheEnabled: (v: boolean) => offlineManager.setAutoCacheEnabled(v),
    clearAutoCache: () => offlineManager.clearAutoCache(),
    clearAllOffline: () => offlineManager.clearAllOffline(),
    wipeOnSignOut: () => offlineManager.wipeOnSignOut(),
  };
}
