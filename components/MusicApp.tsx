"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { api, setAccessKey, getAccessKey } from "@/lib/client";
import { ToastProvider, useToast } from "./Toast";
import { LanguageProvider, useLanguage } from "@/lib/i18n";
import { loadLibrarySnapshot, offlineManager, saveLibrarySnapshot, useOffline } from "@/lib/offline";
import Sidebar, { type LibraryView } from "./shell/Sidebar";
import HomeView from "./shell/HomeView";
import TrackList from "./shell/TrackList";
import GroupGrid from "./shell/GroupGrid";
import SearchView, { type SearchScope } from "./shell/SearchView";
import { groupByAlbum, groupByArtist, type Group } from "@/src/library/collections";
import PlayBar, { type RepeatMode, type RightPanelMode, type SleepTimerState } from "./shell/PlayBar";
import { useActiveDevice } from "@/lib/use-active-device";
import MobileLibraryHub from "./shell/MobileLibraryHub";
import MobileBottomDock, { type MobileTab } from "./shell/MobileBottomDock";
import { EditModal, ConfirmModal } from "./Modals";
import PwaInstallSheet from "./PwaInstallSheet";
import UserGuideModal from "./shell/UserGuideModal";
import type { DownloadTask, Song } from "./types";

const DownloadView = dynamic(() => import("./shell/DownloadView"));
const ProfileView = dynamic(() => import("./shell/ProfileView"));
const RightDrawer = dynamic(() => import("./shell/RightDrawer"));
const FullscreenPlayer = dynamic(() => import("./shell/FullscreenPlayer"));

interface MusicAppProps {
  initialSongs: Song[];
  playlists: Record<string, string[]>;
  binaries: Record<string, string | null>;
  generatedAt: number;
  authRequired: boolean;
  initialKey: string;
  userName?: string;
}

export default function MusicApp(props: MusicAppProps) {
  return (
    <ToastProvider>
      <LanguageProvider>
        <Shell {...props} />
      </LanguageProvider>
    </ToastProvider>
  );
}

function Shell({ initialSongs, playlists, binaries, generatedAt, authRequired, initialKey, userName }: MusicAppProps) {
  const toast = useToast();
  const { t } = useLanguage();
  const { ready: offlineReady, isOnline, autoCacheEnabled, cachedIds, batchProgress } = useOffline();
  const [offlineFilter, setOfflineFilter] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [songs, setSongs] = useState<Song[]>(initialSongs);
  const [syncedAt, setSyncedAt] = useState(generatedAt);
  const [view, setView] = useState<LibraryView>("home");
  const FAV_PLAYLIST = "Favourite Songs";
  const [playlistMap, setPlaylistMap] = useState<Record<string, string[]>>(playlists);
  const favoriteIds = useMemo(() => new Set(playlistMap[FAV_PLAYLIST] ?? []), [playlistMap]);
  const [playlist, setPlaylist] = useState<string | null>(null);
  const [customQueue, setCustomQueue] = useState<Song[] | null>(null);
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("all");
  const [sleepTimer, setSleepTimer] = useState<SleepTimerState>({ mode: "off" });
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const activeDevice = useActiveDevice();
  const [fullscreen, setFullscreen] = useState(false);
  const [rightPanel, setRightPanel] = useState<RightPanelMode>("none");
  const lastRightModeRef = useRef<"queue" | "lyrics">("queue");
  if (rightPanel !== "none") lastRightModeRef.current = rightPanel;
  const [openGroup, setOpenGroup] = useState<Group | null>(null);
  const [editing, setEditing] = useState<Song | null>(null);
  const [deleting, setDeleting] = useState<Song | null>(null);
  const [deletingPlaylist, setDeletingPlaylist] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tasksInFlightRef = useRef(false);
  const sseConnectedRef = useRef(false);
  const syncedAtRef = useRef(syncedAt);
  syncedAtRef.current = syncedAt;
  const restoredTrackRef = useRef(false);

  // Mirror library & playlists into IndexedDB so cold-booting PWA in Airplane Mode has full catalog
  useEffect(() => {
    if (syncedAt > 0) {
      void saveLibrarySnapshot(songs, playlistMap, syncedAt);
      return;
    }
    if (songs.length > 0) return;
    void loadLibrarySnapshot().then((snap) => {
      if (snap && snap.songs.length > 0) {
        setSongs((cur) => (cur.length > 0 ? cur : snap.songs));
        setPlaylistMap((cur) => (Object.keys(cur).length > 0 ? cur : snap.playlists));
        setSyncedAt((cur) => cur || snap.syncedAt);
      }
    });
  }, [songs, playlistMap, syncedAt]);

  // Prune offline-cached entries that no longer exist in the authoritative server catalog
  useEffect(() => {
    if (!offlineReady || !isOnline || syncedAt <= 0) return;
    const validIds = new Set(songs.map((s) => s.id));
    void offlineManager.pruneMissingSongs(validIds);
  }, [offlineReady, isOnline, syncedAt, songs]);

  useEffect(() => {
    if (isOnline) setOfflineFilter(false);
  }, [isOnline]);

  useEffect(() => {
    if (view === "offline" && !autoCacheEnabled && cachedIds.size === 0) {
      setView("home");
    }
  }, [view, autoCacheEnabled, cachedIds.size]);
  // Idle prefetch lazy chunks after first paint so view opens feel 0ms
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void import("./shell/FullscreenPlayer");
      void import("./shell/DownloadView");
      void import("./shell/ProfileView");
      void import("./shell/RightDrawer");
    }, 1800);
    return () => window.clearTimeout(timer);
  }, []);

  // Restore saved shuffle / repeat preferences & handle PWA manifest shortcut ?view=
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const v = params.get("view");
      if (v === "songs" || v === "offline" || v === "download" || v === "search" || v === "albums" || v === "artists") {
        setView(v);
        params.delete("view");
        const qs = params.toString();
        window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
      }
      const savedShuffle = window.localStorage.getItem("oto.shuffle");
      if (savedShuffle === "1") setShuffle(true);
      const savedRepeat = window.localStorage.getItem("oto.repeat");
      if (savedRepeat === "off" || savedRepeat === "all" || savedRepeat === "one") {
        setRepeat(savedRepeat);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onInstalled = () => toast(t("pwa.toastInstalled"), "success");
    window.addEventListener("appinstalled", onInstalled);
    return () => window.removeEventListener("appinstalled", onInstalled);
  }, [toast, t]);

  useEffect(() => {
    try {
      window.localStorage.setItem("oto.shuffle", shuffle ? "1" : "0");
    } catch {
      // ignore
    }
  }, [shuffle]);

  useEffect(() => {
    try {
      window.localStorage.setItem("oto.repeat", repeat);
    } catch {
      // ignore
    }
  }, [repeat]);

  useEffect(() => {
    if (!initialKey) {
      setHasKey(Boolean(getAccessKey()));
      return;
    }
    setAccessKey(initialKey);
    setHasKey(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("key");
    window.history.replaceState({}, "", url.pathname + url.search);
  }, [initialKey]);

  const refreshLibrary = useCallback(async () => {
    try {
      const catalog = await api<{ songs: Song[]; generatedAt: number }>("/api/songs?refresh=1");
      setSongs(catalog.songs);
      setSyncedAt(catalog.generatedAt);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed to refresh library", "error");
    }
  }, [toast]);

  const refreshTasks = useCallback(async () => {
    if (tasksInFlightRef.current) return;
    tasksInFlightRef.current = true;
    try {
      const result = await api<{ tasks: DownloadTask[] }>("/api/tasks");
      setTasks(result.tasks);
    } catch {
      /* transient */
    } finally {
      tasksInFlightRef.current = false;
    }
  }, []);

  // Subscribe to real-time task & library SSE events when online
  useEffect(() => {
    if (!isOnline || typeof EventSource === "undefined") return;
    const key = getAccessKey();
    const url = key ? `/api/player/events?key=${encodeURIComponent(key)}` : "/api/player/events";
    const es = new EventSource(url);
    es.onopen = () => {
      sseConnectedRef.current = true;
    };
    es.onerror = () => {
      sseConnectedRef.current = false;
    };
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as {
          type?: string;
          tasks?: DownloadTask[];
          generatedAt?: number;
        };
        if (msg.type === "tasks" && Array.isArray(msg.tasks)) {
          setTasks(msg.tasks);
        } else if (
          msg.type === "library" &&
          typeof msg.generatedAt === "number" &&
          msg.generatedAt > syncedAtRef.current
        ) {
          void refreshLibrary();
        }
      } catch {
        // ignore malformed frame
      }
    };
    return () => {
      sseConnectedRef.current = false;
      es.close();
    };
  }, [isOnline, hasKey, refreshLibrary]);

  useEffect(() => {
    const active = tasks.some(
      (t) => t.status === "queued" || t.status === "running" || t.status === "downloading" || t.status === "tagging",
    );
    if (!active) {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }
    if (pollRef.current) return;
    pollRef.current = setInterval(() => {
      if (sseConnectedRef.current) return;
      if (typeof document !== "undefined" && document.hidden) return;
      void refreshTasks();
    }, 6000);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [tasks, refreshTasks]);

  const doneCount = tasks.filter((t) => t.status === "done").length;
  const prevDone = useRef(doneCount);
  useEffect(() => {
    if (doneCount > prevDone.current) void refreshLibrary();
    prevDone.current = doneCount;
  }, [doneCount, refreshLibrary]);

  const libraryQueue = useMemo(() => {
    if (!playlist) return songs;
    const ids = new Set(playlistMap[playlist] ?? []);
    return songs.filter((s) => ids.has(s.id));
  }, [songs, playlistMap, playlist]);

  const queue = customQueue ?? libraryQueue;

  /**
   * "Recently Added" is a subset, not a re-sort: addedAt comes from the scan
   * order, so sorting by it only reverses the catalog.
   */
  const visibleSongs = useMemo(() => {
    let base = libraryQueue;
    if ((view === "offline" && !playlist) || offlineFilter) {
      base = base.filter((s) => cachedIds.has(s.id));
    }
    if (view !== "recent" || playlist) return base;
    return [...base].sort((a, b) => b.addedAt - a.addedAt).slice(0, 200);
  }, [libraryQueue, view, playlist, offlineFilter, cachedIds]);
  const current = currentIndex >= 0 ? queue[currentIndex] : undefined;
  const isPlayingCurrent = Boolean(current) && playing;
  const upNext = useMemo(
    () => (currentIndex >= 0 ? queue.slice(currentIndex + 1, currentIndex + 31) : []),
    [queue, currentIndex],
  );
  const customPlaylistNames = useMemo(
    () => Object.keys(playlistMap).filter((n) => n !== FAV_PLAYLIST),
    [playlistMap],
  );

  // Live ref for stable callbacks so memoized child trees (TrackList, HomeView, Sidebar, Dock) never re-render needlessly
  const liveRef = useRef({
    current,
    currentIndex,
    customQueue,
    libraryQueue,
    queue,
    songs,
    playlistMap,
    isOnline,
    cachedIds,
    t,
  });
  liveRef.current = {
    current,
    currentIndex,
    customQueue,
    libraryQueue,
    queue,
    songs,
    playlistMap,
    isOnline,
    cachedIds,
    t,
  };

  const [recentlyPlayedIds, setRecentlyPlayedIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem("oto.recentPlayed.v1");
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });

  // Persist last listened song & update local Recently Played history for HomeView
  useEffect(() => {
    if (!current?.id) return;
    try {
      window.localStorage.setItem("oto.lastSongId", current.id);
    } catch {
      // ignore
    }
    setRecentlyPlayedIds((prev) => {
      if (prev[0] === current.id) return prev;
      const next = [current.id, ...prev.filter((id) => id !== current.id)].slice(0, 24);
      try {
        window.localStorage.setItem("oto.recentPlayed.v1", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [current?.id]);

  useEffect(() => {
    if (restoredTrackRef.current || currentIndex >= 0 || songs.length === 0) return;
    restoredTrackRef.current = true;
    try {
      const lastId = window.localStorage.getItem("oto.lastSongId");
      if (!lastId) return;
      const idx = songs.findIndex((s) => s.id === lastId);
      if (idx >= 0) {
        window.dispatchEvent(new CustomEvent("oto:prepare-paused"));
        setCurrentIndex(idx);
      }
    } catch {
      // ignore
    }
  }, [songs, currentIndex]);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
  }, []);

  useEffect(() => {
    if (sleepTimer.mode !== "until") {
      setSleepRemainingSec(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((sleepTimer.endsAt - Date.now()) / 1000));
      setSleepRemainingSec(left);
      if (left <= 0) {
        window.dispatchEvent(new CustomEvent("oto:pause"));
        setSleepTimer({ mode: "off" });
        setSleepRemainingSec(null);
        toast("Sleep timer paused playback", "info");
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sleepTimer, toast]);

  const handlePlayNext = useCallback((song: Song) => {
    const {
      customQueue: cq,
      libraryQueue: lq,
      currentIndex: ci,
      current: cur,
      isOnline: online,
      cachedIds: cached,
      t: tr,
    } = liveRef.current;
    if (!online && !cached.has(song.id)) {
      toast(tr("offline.toastUnavailable"), "warning");
      return;
    }
    const base = cq ?? lq;
    if (ci < 0 || !cur) {
      const nextQueue = [song, ...base.filter((item) => item.id !== song.id)];
      setCustomQueue(nextQueue);
      setCurrentIndex(0);
      if (typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
        window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: song.id }));
      }
      toast(tr("track.toastPlaying", { title: song.title }), "success");
      return;
    }
    const head = base.slice(0, ci + 1);
    const tail = base.slice(ci + 1).filter((item) => item.id !== song.id);
    setCustomQueue([...head, song, ...tail]);
    toast(tr("track.toastPlayNext", { title: song.title }), "success");
  }, [toast]);

  const handleAddToQueue = useCallback((song: Song) => {
    const {
      customQueue: cq,
      libraryQueue: lq,
      currentIndex: ci,
      current: cur,
      isOnline: online,
      cachedIds: cached,
      t: tr,
    } = liveRef.current;
    if (!online && !cached.has(song.id)) {
      toast(tr("offline.toastUnavailable"), "warning");
      return;
    }
    const base = cq ?? lq;
    if (ci < 0 || !cur) {
      const nextQueue = [song, ...base.filter((item) => item.id !== song.id)];
      setCustomQueue(nextQueue);
      setCurrentIndex(0);
      if (typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
        window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: song.id }));
      }
      toast(tr("track.toastQueued", { title: song.title }), "success");
      return;
    }
    const head = base.slice(0, ci + 1);
    const tail = base.slice(ci + 1).filter((item) => item.id !== song.id);
    setCustomQueue([...head, ...tail, song]);
    toast(tr("track.toastQueued", { title: song.title }), "success");
  }, [toast]);

  const handleSelectUpNext = useCallback((offset: number) => {
    const { currentIndex: ci, queue: q } = liveRef.current;
    const targetIdx = ci + 1 + offset;
    if (targetIdx >= 0 && targetIdx < q.length) {
      setCurrentIndex(targetIdx);
      const chosen = q[targetIdx];
      if (chosen && typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
        window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: chosen.id }));
      }
    }
  }, []);

  const handleGoToArtist = useCallback((song: Song) => {
    const groups = groupByArtist(liveRef.current.songs);
    const key = song.artist || "Unknown Artist";
    const found =
      groups.find((g) => g.key === key) ??
      groups.find((g) => g.songs.some((s) => s.id === song.id));
    if (!found) return;
    setFullscreen(false);
    setPlaylist(null);
    setView("artists");
    setOpenGroup(found);
  }, []);

  const handleGoToAlbum = useCallback((song: Song) => {
    const groups = groupByAlbum(liveRef.current.songs);
    const isUnknown = !song.album || song.album === "Unknown Album";
    const key = isUnknown ? `unknown::${song.artist}` : song.album;
    const found =
      groups.find((g) => g.key === key) ??
      groups.find((g) => g.songs.some((s) => s.id === song.id));
    if (!found) return;
    setFullscreen(false);
    setPlaylist(null);
    setView("albums");
    setOpenGroup(found);
  }, []);

  const handleReorderQueue = useCallback((fromOffset: number, toOffset: number) => {
    if (fromOffset === toOffset) return;
    const { customQueue: cq, libraryQueue: lq, currentIndex: ci } = liveRef.current;
    const base = [...(cq ?? lq)];
    const fromIdx = ci + 1 + fromOffset;
    const toIdx = ci + 1 + toOffset;
    if (fromIdx <= ci || toIdx <= ci || fromIdx >= base.length || toIdx >= base.length) return;
    const [moved] = base.splice(fromIdx, 1);
    base.splice(toIdx, 0, moved);
    setCustomQueue(base);
  }, []);

  const handleRemoveFromQueue = useCallback((offset: number) => {
    const { customQueue: cq, libraryQueue: lq, currentIndex: ci } = liveRef.current;
    const base = [...(cq ?? lq)];
    const targetIdx = ci + 1 + offset;
    if (targetIdx <= ci || targetIdx >= base.length) return;
    base.splice(targetIdx, 1);
    setCustomQueue(base);
  }, []);

  const play = useCallback((song: Song, context?: Song[]) => {
    const { current: cur, isOnline: online, cachedIds: cached, libraryQueue: lq, t: tr } = liveRef.current;
    if (cur?.id === song.id) {
      window.dispatchEvent(new CustomEvent("oto:toggle"));
      return;
    }
    if (!online && !cached.has(song.id)) {
      toast(tr("offline.toastUnavailable"), "warning");
      return;
    }
    const rawContext = context && context.length > 0 ? context : undefined;
    const playableContext =
      !online && rawContext
        ? rawContext.filter((s) => cached.has(s.id))
        : rawContext;

    if (playableContext && playableContext.length > 0) {
      const idx = playableContext.findIndex((s) => s.id === song.id);
      setCustomQueue(playableContext);
      setCurrentIndex(idx >= 0 ? idx : 0);
    } else if (!online) {
      const offlineList = lq.filter((s) => cached.has(s.id));
      const idx = offlineList.findIndex((s) => s.id === song.id);
      setCustomQueue(offlineList);
      setCurrentIndex(idx >= 0 ? idx : 0);
    } else {
      setCustomQueue(null);
      const idx = lq.findIndex((s) => s.id === song.id);
      if (idx >= 0) setCurrentIndex(idx);
    }
    if (typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
      window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: song.id }));
    }
  }, [toast]);

  const shuffleList = useCallback((list: Song[]) => {
    const { isOnline: online, cachedIds: cached, t: tr } = liveRef.current;
    const source = !online ? list.filter((s) => cached.has(s.id)) : list;
    if (source.length === 0) {
      if (!online) toast(tr("offline.toastUnavailable"), "warning");
      return;
    }
    const copy = [...source];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setCustomQueue(copy);
    setCurrentIndex(0);
    if (typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
      window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: copy[0].id }));
    }
  }, [toast]);

  const playAlbum = useCallback((albumSongs: Song[]) => {
    const { isOnline: online, cachedIds: cached, t: tr } = liveRef.current;
    const source = !online ? albumSongs.filter((s) => cached.has(s.id)) : albumSongs;
    if (source.length === 0) {
      if (!online) toast(tr("offline.toastUnavailable"), "warning");
      return;
    }
    setCustomQueue(source);
    setCurrentIndex(0);
    if (typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
      window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: source[0].id }));
    }
  }, [toast]);

  /**
   * Play a specific track by id, from a remote command.
   *
   * The queue comes from the library so "next" keeps working afterwards; if the
   * id is not in the current queue (a track just imported, say) it is appended
   * rather than silently ignored.
   */
  useEffect(() => {
    const onPlayId = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (!id) return;
      const idx = libraryQueue.findIndex((s) => s.id === id);
      if (idx >= 0) {
        setCustomQueue(null);
        setCurrentIndex(idx);
        return;
      }
      const found = songs.find((s) => s.id === id);
      if (found) {
        setCustomQueue([found, ...libraryQueue.filter((s) => s.id !== id)]);
        setCurrentIndex(0);
      }
    };
    window.addEventListener('oto:play-id', onPlayId);
    window.addEventListener('oto:sync-id', onPlayId);
    return () => {
      window.removeEventListener('oto:play-id', onPlayId);
      window.removeEventListener('oto:sync-id', onPlayId);
    };
  }, [libraryQueue, songs]);

  const shuffleAll = useCallback(() => {
    const { isOnline: online, songs: allSongs, cachedIds: cached, t: tr } = liveRef.current;
    const source = !online ? allSongs.filter((s) => cached.has(s.id)) : allSongs;
    if (source.length === 0) {
      if (!online) toast(tr("offline.toastUnavailable"), "warning");
      return;
    }
    const copy = [...source];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setCustomQueue(copy);
    setCurrentIndex(0);
  }, [toast]);


  async function savePlaylists(next: Record<string, string[]>, okMsg: string) {
    try {
      const saved = await api<Record<string, string[]>>("/api/playlists", {
        method: "PUT",
        body: JSON.stringify(next),
      });
      setPlaylistMap(saved);
      toast(okMsg, "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Playlist update failed", "error");
    }
  }

  async function handleCreatePlaylist(name: string) {
    if (playlistMap[name]) {
      setPlaylist(name);
      setView("songs");
      return;
    }
    const next = { ...playlistMap, [name]: [] };
    await savePlaylists(next, `Created playlist “${name}”`);
    setPlaylist(name);
    setView("songs");
  }

  async function handleAddToPlaylist(plName: string, song: Song) {
    const existing = playlistMap[plName] ?? [];
    if (existing.includes(song.id)) {
      toast(`Already in “${plName}”`, "warning");
      return;
    }
    const next = { ...playlistMap, [plName]: [...existing, song.id] };
    await savePlaylists(next, `Added to “${plName}”`);
  }

  async function handleToggleFavorite(song: Song) {
    const existing = playlistMap[FAV_PLAYLIST] ?? [];
    const exists = existing.includes(song.id);
    const updated = exists ? existing.filter((id) => id !== song.id) : [song.id, ...existing];
    const next = { ...playlistMap, [FAV_PLAYLIST]: updated };
    await savePlaylists(next, exists ? "Removed from Favourite Songs" : "Added to Favourite Songs");
  }

  async function handleRemoveFromPlaylist(plName: string, song: Song) {
    const existing = playlistMap[plName] ?? [];
    if (!existing.includes(song.id)) return;
    const next = { ...playlistMap, [plName]: existing.filter((id) => id !== song.id) };
    await savePlaylists(next, `Removed from “${plName}”`);
  }

  async function handleRenamePlaylist(oldName: string, rawNewName: string) {
    const newName = rawNewName.trim();
    if (!newName || newName === oldName) return;
    if (newName === FAV_PLAYLIST || playlistMap[newName]) {
      toast(`Playlist “${newName}” already exists`, "warning");
      return;
    }
    const next: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(playlistMap)) {
      next[k === oldName ? newName : k] = v;
    }
    await savePlaylists(next, `Renamed playlist to “${newName}”`);
    if (playlist === oldName) setPlaylist(newName);
  }

  async function handleDeletePlaylist(plName: string) {
    if (plName === FAV_PLAYLIST) return;
    const next = { ...playlistMap };
    delete next[plName];
    setDeletingPlaylist(null);
    if (playlist === plName) setPlaylist(null);
    await savePlaylists(next, `Deleted playlist “${plName}”`);
  }

  async function handleDelete(song: Song) {
    try {
      await api("/api/delete", { method: "POST", body: JSON.stringify({ filename: `${song.id}.mp3` }) });
      await offlineManager.removeSong(song.id);
      toast("Deleted", "success");
      setDeleting(null);
      await refreshLibrary();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Delete failed", "error");
    }
  }

  async function handleEnrich(song: Song) {
    try {
      const result = await api<{ applied: boolean; bestConfidence: number; candidates: unknown[] }>(
        "/api/enrich",
        { method: "POST", body: JSON.stringify({ filename: `${song.id}.mp3`, apply: true }) },
      );
      if (result.applied) toast("Metadata updated", "success");
      else toast(`No confident match (best ${result.bestConfidence}/90)`, "warning");
      if (result.applied) await refreshLibrary();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Enrich failed", "error");
    }
  }

  const missingBinaries = Object.entries(binaries).filter(([, v]) => !v).map(([k]) => k);
  const activeDownloadCount = tasks.filter(
    (t) =>
      t.status === "queued" ||
      t.status === "running" ||
      t.status === "downloading" ||
      t.status === "tagging" ||
      t.status === "needs_selection",
  ).length;
  const downloadActive = activeDownloadCount > 0;

  const prevViewRef = useRef<LibraryView>("home");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchScope, setSearchScope] = useState<SearchScope>("library");
  const [guideOpen, setGuideOpen] = useState(false);

  const closeGuide = useCallback(() => {
    setGuideOpen(false);
    try {
      window.localStorage.setItem("oto.guideSeen.v1", "1");
    } catch {}
  }, []);

  useEffect(() => {
    const onOpenGuide = () => setGuideOpen(true);
    window.addEventListener("oto:open-guide", onOpenGuide);
    let timer: number | undefined;
    try {
      if (window.localStorage.getItem("oto.guideSeen.v1") !== "1") {
        timer = window.setTimeout(() => setGuideOpen(true), 600);
      }
    } catch {}
    return () => {
      window.removeEventListener("oto:open-guide", onOpenGuide);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (view !== "search") {
      prevViewRef.current = view;
    }
  }, [view]);

  // Global desktop keyboard shortcuts (ignored when typing in inputs / modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;

      // Cmd/Ctrl + K always opens Search
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setFullscreen(false);
        setPlaylist(null);
        setOpenGroup(null);
        setView("search");
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (editing || deleting || deletingPlaylist) return;

      switch (e.key) {
        case " ":
          if (target?.closest("button, a, [role='button'], [role='menuitem']")) return;
          e.preventDefault();
          if (currentIndex < 0 && queue.length > 0) {
            setCurrentIndex(0);
          } else {
            window.dispatchEvent(new CustomEvent("oto:toggle"));
          }
          break;
        case "ArrowRight":
          e.preventDefault();
          if (e.shiftKey) {
            window.dispatchEvent(new CustomEvent("oto:step", { detail: 1 }));
          } else {
            window.dispatchEvent(new CustomEvent("oto:seek-by", { detail: 5 }));
          }
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (e.shiftKey) {
            window.dispatchEvent(new CustomEvent("oto:step", { detail: -1 }));
          } else {
            window.dispatchEvent(new CustomEvent("oto:seek-by", { detail: -5 }));
          }
          break;
        case "m":
        case "M":
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("oto:mute"));
          break;
        case "/":
          e.preventDefault();
          setFullscreen(false);
          setPlaylist(null);
          setOpenGroup(null);
          setView("search");
          break;
        case "[":
          e.preventDefault();
          window.dispatchEvent(new CustomEvent("oto:toggle-sidebar"));
          break;
        case "l":
        case "L":
          e.preventDefault();
          setRightPanel((prev) => (prev === "lyrics" ? "none" : "lyrics"));
          break;
        case "q":
        case "Q":
          e.preventDefault();
          setRightPanel((prev) => (prev === "queue" ? "none" : "queue"));
          break;
        case "f":
        case "F":
          if (current) {
            e.preventDefault();
            setFullscreen((prev) => !prev);
          }
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentIndex, queue.length, current, editing, deleting, deletingPlaylist]);

  const handleSearchScopeChange = useCallback((next: SearchScope) => {
    setSearchScope(next);
    try {
      window.localStorage.setItem("oto.searchScope", next);
    } catch {
      // ignore
    }
  }, []);

  const handleOpenFullscreen = useCallback(() => {
    if (liveRef.current.current) setFullscreen(true);
  }, []);

  const handleDispatchToggle = useCallback(() => {
    window.dispatchEvent(new CustomEvent("oto:toggle"));
  }, []);

  const handleDispatchNext = useCallback(() => {
    window.dispatchEvent(new CustomEvent("oto:step", { detail: 1 }));
  }, []);

  const handleDispatchPrev = useCallback(() => {
    window.dispatchEvent(new CustomEvent("oto:step", { detail: -1 }));
  }, []);

  const handleSidebarView = useCallback((v: LibraryView) => {
    setOpenGroup(null);
    setView(v);
  }, []);

  const handleSidebarPlaylist = useCallback((p: string | null) => {
    setOpenGroup(null);
    setPlaylist(p);
    if (p) setView("songs");
  }, []);

  const handleOpenDownload = useCallback(() => {
    setPlaylist(null);
    setView("download");
  }, []);

  const handleMobileTab = useCallback((tab: MobileTab) => {
    setPlaylist(null);
    setOpenGroup(null);
    if (tab === "home") {
      setView("home");
    } else if (tab === "library") {
      setView("library");
    } else if (tab === "add") {
      setView("download");
    } else if (tab === "search") {
      setView("search");
    }
  }, []);

  const mobileTab: MobileTab =
    view === "download" && !playlist
      ? "add"
      : view === "search" && !playlist
        ? "search"
        : view === "home" && !playlist
          ? "home"
          : "library";

  return (
    <div className="fixed inset-0 flex w-full flex-col overflow-hidden bg-base text-label">
      {/* iOS PWA status-bar scrim so scrolling content fades cleanly beneath the notch / Dynamic Island */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-30 md:hidden"
        style={{
          height: "calc(env(safe-area-inset-top) + 10px)",
          background:
            "linear-gradient(to bottom, var(--bg-base) 0%, color-mix(in srgb, var(--bg-base) 82%, transparent) 62%, transparent 100%)",
        }}
      />

      {!isOnline && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#1a1a1f] px-4 py-1.5 text-xs text-white/90"
        >
          <span className="flex min-w-0 items-center gap-2 truncate">
            <span className="size-2 shrink-0 rounded-full bg-[var(--warning)]" />
            <span className="truncate font-medium">
              {t("offline.banner", { count: cachedIds.size })}
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              if (view === "offline" && !playlist) {
                setOfflineFilter(false);
                setView("songs");
              } else {
                setPlaylist(null);
                setOpenGroup(null);
                setView("offline");
              }
            }}
            className="press shrink-0 rounded-full bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-white/20"
          >
            {view === "offline" && !playlist ? t("offline.showAll") : t("offline.filterOnly")}
          </button>
        </div>
      )}

      {isOnline && batchProgress && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-white/10 bg-[color-mix(in_srgb,var(--tint)_14%,transparent)] px-4 py-1 text-xs font-medium text-white"
        >
          <span className="size-2 animate-pulse rounded-full bg-[var(--tint)]" />
          <span className="tabular">
            {t("offline.cachingProgress", { done: batchProgress.done, total: batchProgress.total })}
          </span>
        </div>
      )}

      {missingBinaries.length > 0 && (
        <p
          role="alert"
          className="t-caption shrink-0 border-b border-[color-mix(in_srgb,var(--warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-1 text-[var(--warning)]"
        >
          <span aria-hidden>! </span>
          Missing binaries: {missingBinaries.join(", ")}
        </p>
      )}

      <div className="relative flex min-h-0 flex-1">
        <Sidebar
          songs={songs}
          view={view}
          playlist={playlist}
          onView={handleSidebarView}
          onPlaylist={handleSidebarPlaylist}
          playlists={customPlaylistNames}
          favoriteCount={favoriteIds.size}
          onCreatePlaylist={(name) => void handleCreatePlaylist(name)}
          onOpenDownload={handleOpenDownload}
          downloadActive={downloadActive}
          onOpenGuide={() => setGuideOpen(true)}
        />

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {view === "home" && !playlist && !openGroup ? (
            <HomeView
              songs={songs}
              playlistMap={playlistMap}
              favoriteIds={favoriteIds}
              recentlyPlayedIds={recentlyPlayedIds}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onPlay={play}
              onPlayAlbum={playAlbum}
              onShuffleAll={shuffleAll}
              onNavigate={setView}
              onSelectPlaylist={handleSidebarPlaylist}
              onOpenGroup={setOpenGroup}
            />
          ) : view === "library" && !playlist ? (
            <MobileLibraryHub
              songs={songs}
              playlists={customPlaylistNames}
              favoriteCount={favoriteIds.size}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onSelectView={(v) => {
                setPlaylist(null);
                setView(v);
              }}
              onSelectPlaylist={(name) => {
                setPlaylist(name);
                setView("songs");
              }}
              onCreatePlaylist={(name) => void handleCreatePlaylist(name)}
              onPlay={play}
            />
          ) : view === "download" && !playlist ? (
            <DownloadView
              tasks={tasks}
              onRefreshTasks={refreshTasks}
              onLibraryChanged={refreshLibrary}
            />
          ) : view === "account" && !playlist ? (
            <ProfileView onBack={() => setView("library")} />
          ) : view === "search" && !playlist && !openGroup ? (
            <SearchView
              songs={songs}
              tasks={tasks}
              currentId={current?.id}
              playing={isPlayingCurrent}
              favoriteIds={favoriteIds}
              playlistNames={customPlaylistNames}
              query={searchQuery}
              scope={searchScope}
              onQueryChange={setSearchQuery}
              onScopeChange={handleSearchScopeChange}
              onClose={() => {
                setOpenGroup(null);
                setView(prevViewRef.current === "search" ? "home" : prevViewRef.current);
              }}
              onOpenDownload={() => setView("download")}
              onPlay={play}
              onOpenGroup={setOpenGroup}
              onPlayNext={handlePlayNext}
              onAddToQueue={handleAddToQueue}
              onGoToArtist={handleGoToArtist}
              onGoToAlbum={handleGoToAlbum}
              onToggleFavorite={(s) => void handleToggleFavorite(s)}
              onAddToPlaylist={(pl, s) => void handleAddToPlaylist(pl, s)}
              onEdit={setEditing}
              onDelete={setDeleting}
              onRefreshTasks={refreshTasks}
            />
          ) : openGroup ? (
            <TrackList
              songs={openGroup.songs}
              view={view}
              playlist={openGroup.name}
              subtitle={openGroup.detail}
              userName={userName}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onPlay={play}
              onPlayAll={playAlbum}
              onShuffleList={shuffleList}
              onEdit={setEditing}
              onDelete={setDeleting}
              onEnrich={(s) => void handleEnrich(s)}
              playlistNames={customPlaylistNames}
              onAddToPlaylist={(pl, s) => void handleAddToPlaylist(pl, s)}
              onPlayNext={handlePlayNext}
              onAddToQueue={handleAddToQueue}
              onGoToArtist={handleGoToArtist}
              onGoToAlbum={handleGoToAlbum}
              favoriteIds={favoriteIds}
              onToggleFavorite={(s) => void handleToggleFavorite(s)}
              onClearPlaylist={() => setOpenGroup(null)}
              onBack={() => setOpenGroup(null)}
            />
          ) : (view === "albums" || view === "artists") && !playlist ? (
            <GroupGrid
              songs={songs}
              mode={view === "albums" ? "albums" : "artists"}
              onOpenGroup={setOpenGroup}
              onBack={() => setView("library")}
            />
          ) : (
            <TrackList
              songs={visibleSongs}
              view={view}
              playlist={playlist}
              userName={userName}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onPlay={play}
              onPlayAll={playAlbum}
              onShuffleList={shuffleList}
              onEdit={setEditing}
              onDelete={setDeleting}
              onEnrich={(s) => void handleEnrich(s)}
              playlistNames={customPlaylistNames}
              isCustomPlaylist={Boolean(playlist)}
              canManagePlaylist={Boolean(playlist && playlist !== FAV_PLAYLIST)}
              onAddToPlaylist={(pl, s) => void handleAddToPlaylist(pl, s)}
              onRemoveFromPlaylist={playlist ? (s) => void handleRemoveFromPlaylist(playlist, s) : undefined}
              onRenamePlaylist={playlist ? (nextName) => void handleRenamePlaylist(playlist, nextName) : undefined}
              onDeletePlaylist={playlist && playlist !== FAV_PLAYLIST ? () => setDeletingPlaylist(playlist) : undefined}
              onPlayNext={handlePlayNext}
              onAddToQueue={handleAddToQueue}
              onGoToArtist={handleGoToArtist}
              onGoToAlbum={handleGoToAlbum}
              favoriteIds={favoriteIds}
              onToggleFavorite={(s) => void handleToggleFavorite(s)}
              onClearPlaylist={() => {
                setPlaylist(null);
                setOpenGroup(null);
              }}
              onBack={() => {
                setPlaylist(null);
                setOpenGroup(null);
                setView("library");
              }}
            />
          )}

          <PlayBar
            queue={queue}
            currentIndex={currentIndex}
            shuffle={shuffle}
            repeat={repeat}
            sleepTimer={sleepTimer}
            sleepRemainingSec={sleepRemainingSec}
            activeDevice={activeDevice}
            rightPanel={rightPanel}
            onToggleRightPanel={(panel) => setRightPanel((prev) => (prev === panel ? "none" : panel))}
            onToggleShuffle={() => setShuffle((s) => !s)}
            onCycleRepeat={cycleRepeat}
            onSetSleepTimer={setSleepTimer}
            onSleepTimerTriggered={() => {
              setSleepTimer({ mode: "off" });
              setSleepRemainingSec(null);
              toast("Sleep timer paused playback", "info");
            }}
            onIndexChange={setCurrentIndex}
            onOpenFullscreen={() => {
              if (current) setFullscreen(true);
            }}
            onPlayingChange={setPlaying}
          />
        </div>

        <RightDrawer
          open={rightPanel !== "none"}
          mode={rightPanel === "none" ? lastRightModeRef.current : rightPanel}
          song={current}
          upNext={upNext}
          onSelectUpNext={handleSelectUpNext}
          onReorderQueue={handleReorderQueue}
          onRemoveFromQueue={handleRemoveFromQueue}
          onSeek={(seconds) => window.dispatchEvent(new CustomEvent("oto:seek", { detail: seconds }))}
          onOpenFullscreen={() => {
            if (current) setFullscreen(true);
          }}
          onClose={() => setRightPanel("none")}
        />
      </div>

      <MobileBottomDock
        activeTab={mobileTab}
        activeDownloads={activeDownloadCount}
        song={current}
        playing={isPlayingCurrent}
        devices={activeDevice.devices}
        activeId={activeDevice.activeId}
        deviceId={activeDevice.deviceId}
        onTransferDevice={activeDevice.transferTo}
        onSelectTab={handleMobileTab}
        onOpenFullscreen={handleOpenFullscreen}
        onTogglePlay={handleDispatchToggle}
        onNext={handleDispatchNext}
        onPrev={handleDispatchPrev}
      />

      {fullscreen && current && (
        <FullscreenPlayer
          song={current}
          starred={favoriteIds.has(current.id)}
          onToggleStar={() => void handleToggleFavorite(current)}
          upNext={upNext}
          playing={isPlayingCurrent}
          shuffle={shuffle}
          repeat={repeat}
          sleepTimer={sleepTimer}
          sleepRemainingSec={sleepRemainingSec}
          devices={activeDevice.devices}
          activeId={activeDevice.activeId}
          deviceId={activeDevice.deviceId}
          onTransferDevice={(id) => void activeDevice.transferTo(id)}
          playlists={playlistMap}
          onAddToPlaylist={(pl, s) => void handleAddToPlaylist(pl, s)}
          onClose={() => setFullscreen(false)}
          onTogglePlay={() => window.dispatchEvent(new CustomEvent("oto:toggle"))}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onCycleRepeat={cycleRepeat}
          onSetSleepTimer={setSleepTimer}
          onNext={() => window.dispatchEvent(new CustomEvent("oto:step", { detail: 1 }))}
          onPrev={() => window.dispatchEvent(new CustomEvent("oto:step", { detail: -1 }))}
          onSeek={(seconds) => window.dispatchEvent(new CustomEvent("oto:seek", { detail: seconds }))}
          onVolume={(vol) => window.dispatchEvent(new CustomEvent("oto:volume", { detail: vol }))}
          onSelectUpNext={handleSelectUpNext}
          onReorderQueue={handleReorderQueue}
          onRemoveFromQueue={handleRemoveFromQueue}
          onGoToArtist={handleGoToArtist}
          onGoToAlbum={handleGoToAlbum}
        />
      )}

      {editing && <EditModal song={editing} onClose={() => setEditing(null)} onSaved={() => void refreshLibrary()} />}
      {deleting && (
        <ConfirmModal
          title={t("modal.deleteSongTitle")}
          message={t("modal.deleteSongMsg", { title: `${deleting.artist} — ${deleting.title}` })}
          confirmLabel={t("common.delete")}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => void handleDelete(deleting)}
        />
      )}
      {deletingPlaylist && (
        <ConfirmModal
          title={t("modal.deletePlaylistTitle")}
          message={t("modal.deletePlaylistMsg", { title: deletingPlaylist })}
          confirmLabel={t("common.delete")}
          danger
          onCancel={() => setDeletingPlaylist(null)}
          onConfirm={() => void handleDeletePlaylist(deletingPlaylist)}
        />
      )}

      <PwaInstallSheet />
      <UserGuideModal
        open={guideOpen}
        onClose={closeGuide}
        onNavigate={(nextView) => {
          setPlaylist(null);
          setOpenGroup(null);
          setView(nextView);
        }}
        onOpenDownload={handleOpenDownload}
      />

      <p className="sr-only" suppressHydrationWarning>
        Library synced at {new Date(syncedAt).toLocaleString()}
      </p>
    </div>
  );
}
