"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, setAccessKey, getAccessKey } from "@/lib/client";
import { ToastProvider, useToast } from "./Toast";
import Sidebar, { type LibraryView } from "./shell/Sidebar";
import HomeView from "./shell/HomeView";
import TrackList from "./shell/TrackList";
import GroupGrid from "./shell/GroupGrid";
import ProfileView from "./shell/ProfileView";
import type { Group } from "@/src/library/collections";
import DownloadView from "./shell/DownloadView";
import PlayBar, { type RightPanelMode } from "./shell/PlayBar";
import RightDrawer from "./shell/RightDrawer";
import FullscreenPlayer from "./shell/FullscreenPlayer";
import MobileLibraryHub from "./shell/MobileLibraryHub";
import MobileBottomDock, { type MobileTab } from "./shell/MobileBottomDock";
import { EditModal, ConfirmModal } from "./Modals";
import type { DownloadTask, Song } from "./types";

interface MusicAppProps {
  initialSongs: Song[];
  playlists: Record<string, string[]>;
  binaries: Record<string, string | null>;
  generatedAt: number;
  authRequired: boolean;
  initialKey: string;
}

export default function MusicApp(props: MusicAppProps) {
  return (
    <ToastProvider>
      <Shell {...props} />
    </ToastProvider>
  );
}

function Shell({ initialSongs, playlists, binaries, generatedAt, authRequired, initialKey }: MusicAppProps) {
  const toast = useToast();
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
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [fullscreen, setFullscreen] = useState(false);
  const [rightPanel, setRightPanel] = useState<RightPanelMode>("none");
  const [openGroup, setOpenGroup] = useState<Group | null>(null);
  const [editing, setEditing] = useState<Song | null>(null);
  const [deleting, setDeleting] = useState<Song | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    try {
      const result = await api<{ tasks: DownloadTask[] }>("/api/tasks");
      setTasks(result.tasks);
    } catch {
      /* transient */
    }
  }, []);

  useEffect(() => {
    const active = tasks.some(
      (t) => t.status === "queued" || t.status === "downloading" || t.status === "tagging",
    );
    if (!active) {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }
    if (pollRef.current) return;
    pollRef.current = setInterval(() => void refreshTasks(), 1200);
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
    if (view !== "recent" || playlist) return libraryQueue;
    return [...libraryQueue].sort((a, b) => b.addedAt - a.addedAt).slice(0, 200);
  }, [libraryQueue, view, playlist]);
  const current = currentIndex >= 0 ? queue[currentIndex] : undefined;
  const isPlayingCurrent = Boolean(current) && playing;
  const upNext = currentIndex >= 0 ? queue.slice(currentIndex + 1, currentIndex + 12) : [];

  function play(song: Song) {
    setCustomQueue(null);
    const idx = libraryQueue.findIndex((s) => s.id === song.id);
    if (idx >= 0) setCurrentIndex(idx);
    if (typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
      window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: song.id }));
    }
  }

  function playAlbum(albumSongs: Song[]) {
    if (albumSongs.length === 0) return;
    setCustomQueue(albumSongs);
    setCurrentIndex(0);
    if (typeof window !== "undefined" && (window as { __otoIsRemote?: boolean }).__otoIsRemote) {
      window.dispatchEvent(new CustomEvent("oto:remote-play-id", { detail: albumSongs[0].id }));
    }
  }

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

  function shuffleAll() {
    if (songs.length === 0) return;
    const copy = [...songs];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setCustomQueue(copy);
    setCurrentIndex(0);
  }

  const onTimeUpdate = useCallback((p: number, d: number, isPlaying: boolean, vol: number) => {
    setProgress(p);
    setDuration(d);
    setPlaying(isPlaying);
    setVolume(vol);
  }, []);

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

  async function handleDelete(song: Song) {
    try {
      await api("/api/delete", { method: "POST", body: JSON.stringify({ filename: `${song.id}.mp3` }) });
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
  const downloadActive = tasks.some((t) => t.status === "queued" || t.status === "downloading");

  const [mobileSearchActive, setMobileSearchActive] = useState(false);

  const mobileTab: MobileTab =
    view === "download" && !playlist
      ? "add"
      : mobileSearchActive && view === "songs" && !playlist
        ? "search"
        : view === "home" && !playlist
          ? "home"
          : "library";

  const handleMobileTab = (tab: MobileTab) => {
    setPlaylist(null);
    if (tab === "home") {
      setMobileSearchActive(false);
      setView("home");
    } else if (tab === "library") {
      setMobileSearchActive(false);
      setView("library");
    } else if (tab === "add") {
      setMobileSearchActive(false);
      setView("download");
    } else if (tab === "search") {
      setMobileSearchActive(true);
      setView("songs");
    }
  };

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-base text-label">
      {authRequired && !hasKey && (
        <p
          role="alert"
          className="t-caption shrink-0 border-b border-[color-mix(in_srgb,var(--warning)_25%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-1 text-[var(--warning)]"
        >
          <span aria-hidden>! </span>
          Read-only: open <code className="font-mono">/?key=&lt;token&gt;</code> once to enable downloads and edits.
        </p>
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
          onView={(v) => {
            setOpenGroup(null);
            setView(v);
          }}
          onPlaylist={(p) => {
            setOpenGroup(null);
            setPlaylist(p);
            if (p) setView("songs");
          }}
          playlists={Object.keys(playlistMap)}
          onCreatePlaylist={(name) => void handleCreatePlaylist(name)}
          onOpenDownload={() => {
            setPlaylist(null);
            setView("download");
          }}
          downloadActive={downloadActive}
        />

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {view === "home" && !playlist ? (
            <HomeView
              songs={songs}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onPlay={play}
              onPlayAlbum={playAlbum}
              onShuffleAll={shuffleAll}
              onNavigate={(v) => setView(v)}
            />
          ) : view === "library" && !playlist ? (
            <MobileLibraryHub
              songs={songs}
              playlists={Object.keys(playlistMap).filter((n) => n !== FAV_PLAYLIST)}
              favoriteCount={favoriteIds.size}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onSelectView={(v) => {
                setMobileSearchActive(false);
                setPlaylist(null);
                setView(v);
              }}
              onSelectPlaylist={(name) => {
                setMobileSearchActive(false);
                setPlaylist(name);
                setView("songs");
              }}
              onCreatePlaylist={(name) => void handleCreatePlaylist(name)}
              onPlay={play}
            />
          ) : view === "download" && !playlist ? (
            <DownloadView
              tasks={tasks}
              onRefreshTasks={() => void refreshTasks()}
              onLibraryChanged={() => void refreshLibrary()}
            />
          ) : view === "account" && !playlist ? (
            <ProfileView />
          ) : openGroup ? (
            <TrackList
              songs={openGroup.songs}
              view={view}
              playlist={openGroup.name}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onPlay={play}
              onEdit={setEditing}
              onDelete={setDeleting}
              onEnrich={(s) => void handleEnrich(s)}
              playlistNames={Object.keys(playlistMap).filter((n) => n !== FAV_PLAYLIST)}
              onAddToPlaylist={(pl, s) => void handleAddToPlaylist(pl, s)}
              favoriteIds={favoriteIds}
              onToggleFavorite={(s) => void handleToggleFavorite(s)}
              onClearPlaylist={() => setOpenGroup(null)}
            />
          ) : (view === "albums" || view === "artists") && !playlist ? (
            <GroupGrid
              songs={songs}
              mode={view === "albums" ? "albums" : "artists"}
              onOpenGroup={(group) => setOpenGroup(group)}
            />
          ) : (
            <TrackList
              songs={visibleSongs}
              view={view}
              playlist={playlist}
              currentId={current?.id}
              playing={isPlayingCurrent}
              onPlay={play}
              onEdit={setEditing}
              onDelete={setDeleting}
              onEnrich={(s) => void handleEnrich(s)}
              playlistNames={Object.keys(playlistMap).filter((n) => n !== FAV_PLAYLIST)}
              onAddToPlaylist={(pl, s) => void handleAddToPlaylist(pl, s)}
              favoriteIds={favoriteIds}
              onToggleFavorite={(s) => void handleToggleFavorite(s)}
              onClearPlaylist={() => {
                setPlaylist(null);
                setOpenGroup(null);
              }}
            />
          )}

          <PlayBar
            queue={queue}
            currentIndex={currentIndex}
            shuffle={shuffle}
            rightPanel={rightPanel}
            onToggleRightPanel={(panel) => setRightPanel((prev) => (prev === panel ? "none" : panel))}
            onToggleShuffle={() => setShuffle((s) => !s)}
            onIndexChange={setCurrentIndex}
            onOpenFullscreen={() => {
              if (current) setFullscreen(true);
            }}
            onTimeUpdate={onTimeUpdate}
          />
        </div>

        {rightPanel !== "none" && (
          <RightDrawer
            mode={rightPanel}
            song={current}
            upNext={upNext}
            progress={progress}
            duration={duration || current?.duration || 0}
            onSelectSong={(s) => {
              const idx = queue.findIndex((item) => item.id === s.id);
              if (idx >= 0) setCurrentIndex(idx);
            }}
            onSeek={(seconds) => window.dispatchEvent(new CustomEvent("oto:seek", { detail: seconds }))}
            onOpenFullscreen={() => {
              if (current) setFullscreen(true);
            }}
            onClose={() => setRightPanel("none")}
          />
        )}
      </div>

      <MobileBottomDock
        activeTab={mobileTab}
        song={current}
        playing={isPlayingCurrent}
        onSelectTab={handleMobileTab}
        onOpenFullscreen={() => {
          if (current) setFullscreen(true);
        }}
        onTogglePlay={() => window.dispatchEvent(new CustomEvent("oto:toggle"))}
        onNext={() => window.dispatchEvent(new CustomEvent("oto:step", { detail: 1 }))}
      />

      {fullscreen && current && (
        <FullscreenPlayer
          song={current}
          starred={favoriteIds.has(current.id)}
          onToggleStar={() => void handleToggleFavorite(current)}
          upNext={upNext}
          playing={isPlayingCurrent}
          shuffle={shuffle}
          progress={progress}
          duration={duration || current.duration || 0}
          volume={volume}
          onClose={() => setFullscreen(false)}
          onTogglePlay={() => window.dispatchEvent(new CustomEvent("oto:toggle"))}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onNext={() => window.dispatchEvent(new CustomEvent("oto:step", { detail: 1 }))}
          onPrev={() => window.dispatchEvent(new CustomEvent("oto:step", { detail: -1 }))}
          onSeek={(seconds) => window.dispatchEvent(new CustomEvent("oto:seek", { detail: seconds }))}
          onVolume={(vol) => window.dispatchEvent(new CustomEvent("oto:volume", { detail: vol }))}
          onSelectSong={(s) => {
            const idx = queue.findIndex((item) => item.id === s.id);
            if (idx >= 0) setCurrentIndex(idx);
          }}
        />
      )}

      {editing && <EditModal song={editing} onClose={() => setEditing(null)} onSaved={() => void refreshLibrary()} />}
      {deleting && (
        <ConfirmModal
          title="Delete song"
          message={`Delete “${deleting.artist} — ${deleting.title}” from the library? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => void handleDelete(deleting)}
        />
      )}

      <p className="sr-only" suppressHydrationWarning>
        Library synced at {new Date(syncedAt).toLocaleString()}
      </p>
    </div>
  );
}
