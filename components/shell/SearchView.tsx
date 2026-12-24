"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { api, getAccessKey, thumbUrl } from "@/lib/client";
import { previewController, type PreviewSnapshot } from "@/lib/preview-player";
import { useLanguage } from "@/lib/i18n";
import { groupByAlbum, groupByArtist, type Group } from "@/src/library/collections";
import { useToast } from "../Toast";
import type { DownloadTask, Song } from "../types";
import SwipePlayNextRow from "./SwipePlayNextRow";
import SourcePickerModal from "./SourcePickerModal";

export type SearchScope = "online" | "library";

interface OnlineResult {
  id: string;
  title: string;
  artist: string;
  album: string;
  year?: number;
  duration: number;
  coverUrl: string;
  previewUrl: string;
  query: string;
  inLibrary: boolean;
}

type RecentEntry =
  | {
      kind: "song";
      id: string;
      title: string;
      artist: string;
      coverUrl: string;
      ts: number;
    }
  | {
      kind: "album";
      key: string;
      name: string;
      artist: string;
      coverUrl: string;
      ts: number;
    }
  | {
      kind: "artist";
      key: string;
      name: string;
      coverUrl: string;
      ts: number;
    }
  | {
      kind: "online";
      id: string;
      title: string;
      artist: string;
      album: string;
      coverUrl: string;
      query: string;
      previewUrl: string;
      ts: number;
    };

interface DuplicateMatch {
  filename: string;
  reason: string;
  song: { title: string; artist: string };
}

interface SearchViewProps {
  songs: Song[];
  tasks?: DownloadTask[];
  currentId?: string;
  playing: boolean;
  favoriteIds: Set<string>;
  playlistNames: string[];
  query: string;
  scope: SearchScope;
  onQueryChange: (q: string) => void;
  onScopeChange: (s: SearchScope) => void;
  onClose: () => void;
  onOpenDownload?: () => void;
  onPlay: (song: Song, context?: Song[]) => void;
  onOpenGroup: (group: Group) => void;
  onPlayNext: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
  onGoToArtist?: (song: Song) => void;
  onGoToAlbum?: (song: Song) => void;
  onToggleFavorite: (song: Song) => void;
  onAddToPlaylist: (playlist: string, song: Song) => void;
  onEdit: (song: Song) => void;
  onDelete: (song: Song) => void;
  onRefreshTasks: () => void;
}

const RECENT_STORAGE_KEY = "oto.recentSearches.v1";
const MAX_RECENTS = 20;

function loadRecents(): RecentEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentEntry[]) : [];
  } catch {
    return [];
  }
}

function saveRecents(entries: RecentEntry[]) {
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_RECENTS)));
  } catch {
    // ignore storage errors
  }
}

function recentKey(entry: RecentEntry): string {
  if (entry.kind === "song") return `song:${entry.id}`;
  if (entry.kind === "album") return `album:${entry.key}`;
  if (entry.kind === "artist") return `artist:${entry.key}`;
  return `online:${entry.id}`;
}

function normalizeMatch(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

function albumArtistLabel(group: Group): string {
  const artists = [...new Set(group.songs.map((s) => s.artist).filter(Boolean))];
  if (artists.length === 0) return "Unknown Artist";
  if (artists.length === 1) return artists[0];
  return artists.length <= 2 ? artists.join(", ") : "Various Artists";
}

function SearchView({
  songs,
  tasks = [],
  currentId,
  playing,
  favoriteIds,
  playlistNames,
  query,
  scope,
  onQueryChange,
  onScopeChange,
  onClose,
  onOpenDownload,
  onPlay,
  onOpenGroup,
  onPlayNext,
  onAddToQueue,
  onGoToArtist,
  onGoToAlbum,
  onToggleFavorite,
  onAddToPlaylist,
  onEdit,
  onDelete,
  onRefreshTasks,
}: SearchViewProps) {
  const toast = useToast();
  const { t } = useLanguage();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [recents, setRecents] = useState<RecentEntry[]>(() => loadRecents());
  const [onlineResults, setOnlineResults] = useState<OnlineResult[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);
  const [onlineSearchedQuery, setOnlineSearchedQuery] = useState("");
  const [queuedIds, setQueuedIds] = useState<Record<string, "queuing" | "queued">>({});
  const inFlightDownloadRef = useRef<Set<string>>(new Set());

  const taskByQuery = useMemo(() => {
    const map = new Map<string, DownloadTask>();
    for (const task of tasks) {
      const key = normalizeMatch(task.query);
      if (!key) continue;
      const existing = map.get(key);
      // Prefer active or most recent task for the same normalized query
      if (!existing || task.updatedAt > existing.updatedAt) {
        map.set(key, task);
      }
    }
    return map;
  }, [tasks]);

  const activeTasksCount = useMemo(
    () =>
      tasks.filter(
        (tk) =>
          tk.status === "queued" ||
          tk.status === "running" ||
          tk.status === "downloading" ||
          tk.status === "tagging" ||
          tk.status === "needs_selection",
      ).length,
    [tasks],
  );
  const [previewSnap, setPreviewSnap] = useState<PreviewSnapshot>(() =>
    previewController.getSnapshot(),
  );
  const [menuSong, setMenuSong] = useState<Song | null>(null);
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [dupePrompt, setDupePrompt] = useState<{
    item: {
      id: string;
      title: string;
      artist: string;
      album: string;
      coverUrl: string;
      query: string;
      previewUrl: string;
      duration?: number;
    };
    matches: DuplicateMatch[];
  } | null>(null);
  const [sourcePickerItem, setSourcePickerItem] = useState<{
    id: string;
    title: string;
    artist: string;
    album: string;
    coverUrl: string;
    query: string;
    previewUrl: string;
    duration?: number;
  } | null>(null);

  useEffect(() => {
    return previewController.subscribeState(setPreviewSnap);
  }, []);

  // Clean up preview audio on unmount
  useEffect(() => {
    return () => {
      previewController.stop();
    };
  }, []);

  // Build library indexes
  const songById = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);
  const songByNormKey = useMemo(() => {
    const map = new Map<string, Song>();
    for (const s of songs) {
      map.set(`${normalizeMatch(s.artist)}::${normalizeMatch(s.title)}`, s);
    }
    return map;
  }, [songs]);

  const albums = useMemo(() => groupByAlbum(songs), [songs]);
  const artists = useMemo(() => groupByArtist(songs), [songs]);
  const albumByKey = useMemo(() => new Map(albums.map((a) => [a.key, a])), [albums]);
  const artistByKey = useMemo(() => new Map(artists.map((a) => [a.key, a])), [artists]);

  const deferredQuery = useDeferredValue(query);
  const trimmed = deferredQuery.trim();

  // Library instant search with relevance ranking
  const libraryMatches = useMemo(() => {
    if (!trimmed) {
      return { artists: [] as Group[], albums: [] as Group[], songs: [] as Song[] };
    }
    const needle = trimmed.toLowerCase();

    const matchedArtists = artists
      .filter((a) => a.name.toLowerCase().includes(needle))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(needle) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(needle) ? 0 : 1;
        return aStarts - bStarts || b.songs.length - a.songs.length;
      })
      .slice(0, 6);

    const matchedAlbums = albums
      .filter((a) => {
        const artistLabel = albumArtistLabel(a).toLowerCase();
        return a.name.toLowerCase().includes(needle) || artistLabel.includes(needle);
      })
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(needle) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(needle) ? 0 : 1;
        return aStarts - bStarts || b.songs.length - a.songs.length;
      })
      .slice(0, 8);

    const matchedSongs = songs
      .filter((s) => {
        const hay = `${s.title} ${s.artist} ${s.album} ${s.genre ?? ""}`.toLowerCase();
        return hay.includes(needle);
      })
      .sort((a, b) => {
        const score = (s: Song) => {
          const t = s.title.toLowerCase();
          const ar = s.artist.toLowerCase();
          if (t === needle) return 0;
          if (t.startsWith(needle)) return 1;
          if (ar === needle) return 2;
          if (ar.startsWith(needle)) return 3;
          if (t.includes(needle)) return 4;
          return 5;
        };
        return score(a) - score(b) || a.title.localeCompare(b.title);
      })
      .slice(0, 40);

    return { artists: matchedArtists, albums: matchedAlbums, songs: matchedSongs };
  }, [trimmed, artists, albums, songs]);

  // Debounced online search when in OTO Music scope
  useEffect(() => {
    if (scope !== "online" || !trimmed) {
      setSearchingOnline(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearchingOnline(true);
      try {
        const key = getAccessKey();
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
          credentials: "same-origin",
          headers: key ? { "x-oto-key": key } : undefined,
        });
        if (!res.ok) throw new Error("Search failed");
        const data = (await res.json()) as { results?: OnlineResult[] };
        setOnlineResults(data.results ?? []);
        setOnlineSearchedQuery(trimmed);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setOnlineResults([]);
          setOnlineSearchedQuery(trimmed);
        }
      } finally {
        if (!controller.signal.aborted) setSearchingOnline(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [scope, trimmed]);

  function pushRecent(entry: RecentEntry) {
    setRecents((prev) => {
      const k = recentKey(entry);
      const next = [entry, ...prev.filter((item) => recentKey(item) !== k)].slice(0, MAX_RECENTS);
      saveRecents(next);
      return next;
    });
  }

  function clearRecents() {
    setRecents([]);
    saveRecents([]);
  }

  function stopPreview() {
    previewController.stop();
  }

  function togglePreview(item: { id: string; previewUrl: string }) {
    previewController.toggle(item, (reason) => {
      toast(reason === "no_preview" ? t("dl.noPreview") : t("dl.previewFailed"), "warning");
    });
  }

  async function enqueueOnline(
    item: {
      id: string;
      title: string;
      artist: string;
      album: string;
      coverUrl: string;
      query: string;
      previewUrl: string;
      duration?: number;
    },
    directUrl?: string,
    force = false,
  ) {
    if (!directUrl && !force && (queuedIds[item.id] || inFlightDownloadRef.current.has(item.id))) return;
    inFlightDownloadRef.current.add(item.id);
    setQueuedIds((p) => ({ ...p, [item.id]: "queuing" }));
    pushRecent({
      kind: "online",
      id: item.id,
      title: item.title,
      artist: item.artist,
      album: item.album,
      coverUrl: item.coverUrl,
      query: item.query,
      previewUrl: item.previewUrl,
      ts: Date.now(),
    });
    try {
      const result = await api<{
        duplicates: Record<string, DuplicateMatch[]>;
        task: DownloadTask | null;
        alreadyQueued?: boolean;
        instant?: boolean;
      }>("/api/download", {
        method: "POST",
        body: JSON.stringify({
          query: item.query,
          duration: item.duration || undefined,
          directUrl,
          priority: Boolean(directUrl),
          force,
        }),
      });
      if (!force && Object.keys(result.duplicates || {}).length > 0) {
        setQueuedIds((p) => {
          const next = { ...p };
          delete next[item.id];
          return next;
        });
        const flatMatches = Object.values(result.duplicates).flat().slice(0, 3);
        setDupePrompt({ item, matches: flatMatches });
        return;
      }
      setQueuedIds((p) => ({ ...p, [item.id]: "queued" }));
      if (result.instant) {
        toast(t("search.instantAddedToast", { title: item.title }), "success");
      } else if (result.alreadyQueued) {
        toast(t("dl.alreadyQueued", { title: item.title }), "info");
      } else if (directUrl) {
        toast(t("dl.sourceSelectedToast"), "success");
      } else {
        toast(t("search.addedToast", { title: item.title }), "success");
      }
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : t("search.addFailed"), "error");
      setQueuedIds((p) => {
        const next = { ...p };
        delete next[item.id];
        return next;
      });
    } finally {
      inFlightDownloadRef.current.delete(item.id);
    }
  }

  function handleSelectSong(song: Song, context?: Song[]) {
    stopPreview();
    pushRecent({
      kind: "song",
      id: song.id,
      title: song.title,
      artist: song.artist,
      coverUrl: song.coverUrl,
      ts: Date.now(),
    });
    onPlay(song, context ?? songs);
  }

  function handleSelectAlbum(group: Group) {
    stopPreview();
    pushRecent({
      kind: "album",
      key: group.key,
      name: group.name,
      artist: albumArtistLabel(group),
      coverUrl: group.coverUrl,
      ts: Date.now(),
    });
    onOpenGroup(group);
  }

  function handleSelectArtist(group: Group) {
    stopPreview();
    pushRecent({
      kind: "artist",
      key: group.key,
      name: group.name,
      coverUrl: group.coverUrl,
      ts: Date.now(),
    });
    onOpenGroup(group);
  }

  function findLocalForOnline(item: { artist: string; title: string }): Song | undefined {
    return songByNormKey.get(`${normalizeMatch(item.artist)}::${normalizeMatch(item.title)}`);
  }

  // Resolve stored recents against current library state
  const resolvedRecents = useMemo(() => {
    const items: Array<
      | { kind: "song"; song: Song }
      | { kind: "album"; group: Group; artist: string }
      | { kind: "artist"; group: Group }
      | { kind: "online"; entry: Extract<RecentEntry, { kind: "online" }> }
    > = [];

    for (const entry of recents) {
      if (entry.kind === "song") {
        const song = songById.get(entry.id);
        if (song) items.push({ kind: "song", song });
      } else if (entry.kind === "album") {
        const group = albumByKey.get(entry.key);
        if (group) items.push({ kind: "album", group, artist: albumArtistLabel(group) });
      } else if (entry.kind === "artist") {
        const group = artistByKey.get(entry.key);
        if (group) items.push({ kind: "artist", group });
      } else if (entry.kind === "online") {
        const local = songByNormKey.get(`${normalizeMatch(entry.artist)}::${normalizeMatch(entry.title)}`);
        if (local) {
          items.push({ kind: "song", song: local });
        } else {
          items.push({ kind: "online", entry });
        }
      }
    }
    return items;
  }, [recents, songById, albumByKey, artistByKey, songByNormKey]);

  const totalLibraryCount =
    libraryMatches.artists.length + libraryMatches.albums.length + libraryMatches.songs.length;

  return (
    <section
      aria-label="Search"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-base"
    >
      {/* Top fixed header: Search pill + circular Close button + 2-segment toggle */}
      <div
        className="shrink-0 bg-base px-4 pb-3 md:px-7"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 24px)" }}
      >
        <div className="mx-auto w-full max-w-[760px]">
          {/* Row 1: Search Pill + Circular X Close Button */}
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-[44px] min-w-0 flex-1 items-center gap-2.5 rounded-full border border-white/[0.16] bg-[#1c1c1e]/95 px-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors focus-within:border-white/30"
            >
              <svg
                className="size-[17px] shrink-0 text-white/75"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <circle cx="11" cy="11" r="7" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>

              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    if (query) onQueryChange("");
                    else onClose();
                  }
                }}
                placeholder={t("search.placeholder")}
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                style={{ outline: "none" }}
                className="min-w-0 flex-1 bg-transparent text-[16px] text-white caret-[var(--tint)] placeholder:text-white/40 [&::-webkit-search-cancel-button]:hidden"
              />

              {query.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onQueryChange("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search text"
                  className="press grid size-[22px] shrink-0 place-items-center rounded-full bg-white/20 text-black/80 transition-colors hover:bg-white/30"
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                stopPreview();
                onClose();
              }}
              aria-label="Close search"
              className="press grid size-[44px] shrink-0 place-items-center rounded-full border border-white/[0.16] bg-[#1c1c1e]/95 text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors hover:bg-white/[0.16]"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                aria-hidden
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          {/* Row 2: Apple Music style 2-segment dark-glass pill toggle */}
          <div
            role="tablist"
            aria-label="Search scope"
            className="relative mt-3 grid h-[38px] grid-cols-2 rounded-full border border-white/[0.14] bg-white/[0.11] p-[3px]"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-[3px] left-[3px] w-[calc(50%-3px)] rounded-full border border-white/[0.08] bg-[#141416] shadow-[0_2px_10px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] transition-transform duration-200 ease-out"
              style={{
                transform: scope === "online" ? "translateX(0%)" : "translateX(100%)",
              }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={scope === "online"}
              onClick={() => onScopeChange("online")}
              className={`relative z-10 rounded-full text-[14px] font-semibold tracking-[-0.01em] transition-colors ${
                scope === "online" ? "text-white" : "text-white/70 hover:text-white/90"
              }`}
            >
              {t("search.scopeOnline")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === "library"}
              onClick={() => onScopeChange("library")}
              className={`relative z-10 rounded-full text-[14px] font-semibold tracking-[-0.01em] transition-colors ${
                scope === "library" ? "text-white" : "text-white/70 hover:text-white/90"
              }`}
            >
              {t("search.scopeLibrary")}
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Results / Recently Searched */}
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin pb-44 md:pb-28">
        <div className="mx-auto w-full max-w-[760px]">
          {!trimmed ? (
            /* Empty query: Recently Searched */
            <div>
              <div className="flex items-baseline justify-between px-4 pb-2.5 pt-2 md:px-7">
                <h2 className="text-[18px] font-bold tracking-[-0.02em] text-white">
                  {t("search.recent")}
                </h2>
                {resolvedRecents.length > 0 && (
                  <button
                    type="button"
                    onClick={clearRecents}
                    className="press text-[15px] font-medium text-[var(--tint-text)] transition-opacity hover:opacity-80"
                  >
                    {t("search.clear")}
                  </button>
                )}
              </div>

              <div className="border-t border-white/[0.11]">
                {resolvedRecents.length === 0 ? (
                  <div className="px-6 py-16 text-center">
                    <p className="text-[15px] font-medium text-white/50">{t("search.noRecents")}</p>
                    <p className="mt-1.5 text-[13px] text-white/35">
                      {scope === "library"
                        ? t("search.libraryPrompt")
                        : t("search.prompt")}
                    </p>
                  </div>
                ) : (
                  <ul role="list">
                    {resolvedRecents.map((item, idx) => {
                      if (item.kind === "song") {
                        const s = item.song;
                        return (
                          <SearchRow
                            key={`recent-song-${s.id}-${idx}`}
                            starred={favoriteIds.has(s.id)}
                            coverUrl={s.coverUrl}
                            title={s.title}
                            subtitle={`Song · ${s.artist}`}
                            active={currentId === s.id}
                            playing={currentId === s.id && playing}
                            onClick={() => handleSelectSong(s)}
                            onSwipePlayNext={() => onPlayNext(s)}
                            swipeLabel={t("track.playNext")}
                            right={
                              <MoreButton
                                label={`More actions for ${s.title}`}
                                onClick={() => {
                                  setShowPlaylistPicker(false);
                                  setMenuSong(s);
                                }}
                              />
                            }
                          />
                        );
                      }
                      if (item.kind === "album") {
                        return (
                          <SearchRow
                            key={`recent-album-${item.group.key}-${idx}`}
                            coverUrl={item.group.coverUrl}
                            title={item.group.name}
                            subtitle={`Album · ${item.artist}`}
                            onClick={() => handleSelectAlbum(item.group)}
                            right={<ChevronRight />}
                          />
                        );
                      }
                      if (item.kind === "artist") {
                        return (
                          <SearchRow
                            key={`recent-artist-${item.group.key}-${idx}`}
                            coverUrl={item.group.coverUrl}
                            title={item.group.name}
                            subtitle="Artist"
                            roundArtwork
                            onClick={() => handleSelectArtist(item.group)}
                            right={<ChevronRight />}
                          />
                        );
                      }
                      const entry = item.entry;
                      const dlState = queuedIds[entry.id];
                      const isEntryPreviewing = previewSnap.id === entry.id;
                      const isEntryLoading = isEntryPreviewing && previewSnap.status === "loading";
                      return (
                        <SearchRow
                          key={`recent-online-${entry.id}-${idx}`}
                          coverUrl={entry.coverUrl}
                          title={entry.title}
                          subtitle={`Song · ${entry.artist}`}
                          canPreview={Boolean(entry.previewUrl)}
                          previewing={isEntryPreviewing}
                          previewLoading={isEntryLoading}
                          previewProgress={isEntryPreviewing ? previewSnap.progress : 0}
                          previewText={isEntryLoading ? t("dl.previewLoading") : t("search.previewing")}
                          onClick={() => togglePreview(entry)}
                          right={
                            <OnlineActionButton
                              state={dlState}
                              task={taskByQuery.get(normalizeMatch(entry.query))}
                              hasPreview={Boolean(entry.previewUrl)}
                              isPreviewing={isEntryPreviewing}
                              isLoadingPreview={isEntryLoading}
                              previewLabel={t("dl.previewBtn")}
                              stopLabel={t("dl.stopPreviewBtn")}
                              onPreview={() => togglePreview(entry)}
                              onChooseSource={() => setSourcePickerItem(entry)}
                              chooseSourceLabel={t("dl.chooseSource")}
                              addLabel={t("dl.downloadBtn")}
                              onAdd={() => void enqueueOnline(entry)}
                            />
                          }
                        />
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          ) : scope === "library" ? (
            /* Typing in Library */
            <div className="border-t border-white/[0.11]">
              {totalLibraryCount === 0 ? (
                <div className="px-6 py-16 text-center">
                  <p className="text-[16px] font-semibold text-white/80">
                    No Results in Library
                  </p>
                  <p className="mt-1 text-[13.5px] text-white/45">
                    Try searching OTO Music to find and download “{trimmed}”.
                  </p>
                  <button
                    type="button"
                    onClick={() => onScopeChange("online")}
                    className="press mt-5 inline-flex items-center gap-1.5 rounded-full bg-[var(--tint)] px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm"
                  >
                    Search OTO Music
                  </button>
                </div>
              ) : (
                <ul role="list">
                  {libraryMatches.artists.map((group) => (
                    <SearchRow
                      key={`lib-artist-${group.key}`}
                      coverUrl={group.coverUrl}
                      title={group.name}
                      subtitle="Artist"
                      roundArtwork
                      onClick={() => handleSelectArtist(group)}
                      right={<ChevronRight />}
                    />
                  ))}
                  {libraryMatches.albums.map((group) => (
                    <SearchRow
                      key={`lib-album-${group.key}`}
                      coverUrl={group.coverUrl}
                      title={group.name}
                      subtitle={`Album · ${albumArtistLabel(group)}`}
                      onClick={() => handleSelectAlbum(group)}
                      right={<ChevronRight />}
                    />
                  ))}
                  {libraryMatches.songs.map((song) => (
                    <SearchRow
                      key={`lib-song-${song.id}`}
                      starred={favoriteIds.has(song.id)}
                      coverUrl={song.coverUrl}
                      title={song.title}
                      subtitle={`Song · ${song.artist}`}
                      active={currentId === song.id}
                      playing={currentId === song.id && playing}
                      onClick={() => handleSelectSong(song, libraryMatches.songs)}
                      onSwipePlayNext={() => onPlayNext(song)}
                      swipeLabel={t("track.playNext")}
                      right={
                        <MoreButton
                          label={`More actions for ${song.title}`}
                          onClick={() => {
                            setShowPlaylistPicker(false);
                            setMenuSong(song);
                          }}
                        />
                      }
                    />
                  ))}
                </ul>
              )}
            </div>
          ) : (
            /* Typing in OTO Music (online catalog) */
            <div className="border-t border-white/[0.11]">
              {activeTasksCount > 0 && onOpenDownload && (
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] bg-white/[0.03] px-4 py-2 text-[12px] md:px-6">
                  <span className="flex items-center gap-2 text-white/75">
                    <span className="size-2 animate-pulse rounded-full bg-[var(--tint)]" />
                    {activeTasksCount === 1
                      ? t("dl.inProgressSingle")
                      : t("dl.inProgress", { count: activeTasksCount })}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenDownload}
                    className="press font-semibold text-[var(--tint-text)] hover:underline"
                  >
                    {t("search.viewProgress")} →
                  </button>
                </div>
              )}
              {searchingOnline ? (
                <div className="divide-y divide-white/[0.08]">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex items-center py-2.5 pl-[26px] pr-4 md:pr-7">
                      <div className="size-[54px] shrink-0 animate-pulse rounded-[8px] bg-white/[0.08]" />
                      <div className="ml-3.5 min-w-0 flex-1 space-y-2">
                        <div className="h-4 w-44 animate-pulse rounded bg-white/[0.09]" />
                        <div className="h-3 w-28 animate-pulse rounded bg-white/[0.06]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : onlineResults.length === 0 && onlineSearchedQuery === trimmed ? (
                <div className="px-6 py-16 text-center">
                  <p className="text-[16px] font-semibold text-white/80">
                    {t("search.noResults", { query: trimmed })}
                  </p>
                  <p className="mt-1.5 text-[13.5px] text-white/45">
                    {t("search.noResultsHint")}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setSourcePickerItem({
                        id: `direct-${trimmed}`,
                        title: trimmed,
                        artist: "",
                        album: "",
                        coverUrl: "",
                        query: trimmed,
                        previewUrl: "",
                      })
                    }
                    className="press mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--tint)] px-4 py-2 text-[13px] font-semibold text-white hover:brightness-110"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <circle cx="11" cy="11" r="7" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <span>{t("search.searchSourcesBtn")}</span>
                  </button>
                </div>
              ) : (
                <>
                  <ul role="list">
                    {onlineResults.map((item) => {
                      const localSong = findLocalForOnline(item);
                      const inLib = Boolean(localSong || item.inLibrary);
                      const dlState = queuedIds[item.id];
                      const matchedTask = taskByQuery.get(normalizeMatch(item.query));
                      const isItemPreviewing = !localSong && previewSnap.id === item.id;
                      const isItemLoading = isItemPreviewing && previewSnap.status === "loading";
                      return (
                        <SearchRow
                          key={`online-${item.id}`}
                          starred={localSong ? favoriteIds.has(localSong.id) : false}
                          coverUrl={localSong?.coverUrl || item.coverUrl}
                          title={item.title}
                          subtitle={`Song · ${item.artist}`}
                          active={localSong ? currentId === localSong.id : false}
                          playing={localSong ? currentId === localSong.id && playing : false}
                          canPreview={!localSong && Boolean(item.previewUrl)}
                          previewing={isItemPreviewing}
                          previewLoading={isItemLoading}
                          previewProgress={isItemPreviewing ? previewSnap.progress : 0}
                          previewText={isItemLoading ? t("dl.previewLoading") : t("search.previewing")}
                          onSwipePlayNext={localSong ? () => onPlayNext(localSong) : undefined}
                          swipeLabel={t("track.playNext")}
                          onClick={() => {
                            if (localSong) {
                              handleSelectSong(localSong);
                            } else {
                              pushRecent({
                                kind: "online",
                                id: item.id,
                                title: item.title,
                                artist: item.artist,
                                album: item.album,
                                coverUrl: item.coverUrl,
                                query: item.query,
                                previewUrl: item.previewUrl,
                                ts: Date.now(),
                              });
                              togglePreview(item);
                            }
                          }}
                          right={
                            localSong ? (
                              <MoreButton
                                label={`More actions for ${localSong.title}`}
                                onClick={() => {
                                  setShowPlaylistPicker(false);
                                  setMenuSong(localSong);
                                }}
                              />
                            ) : inLib ? (
                              <span
                                title={t("search.inLibrary")}
                                className="grid size-8 place-items-center text-[var(--success)]"
                              >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                              </span>
                            ) : (
                              <OnlineActionButton
                                state={dlState}
                                task={matchedTask}
                                hasPreview={Boolean(item.previewUrl)}
                                isPreviewing={isItemPreviewing}
                                isLoadingPreview={isItemLoading}
                                previewLabel={t("dl.previewBtn")}
                                stopLabel={t("dl.stopPreviewBtn")}
                                onPreview={() => {
                                  pushRecent({
                                    kind: "online",
                                    id: item.id,
                                    title: item.title,
                                    artist: item.artist,
                                    album: item.album,
                                    coverUrl: item.coverUrl,
                                    query: item.query,
                                    previewUrl: item.previewUrl,
                                    ts: Date.now(),
                                  });
                                  togglePreview(item);
                                }}
                                onChooseSource={() => setSourcePickerItem(item)}
                                chooseSourceLabel={t("dl.chooseSource")}
                                addLabel={t("dl.downloadBtn")}
                                onAdd={() => void enqueueOnline(item)}
                              />
                            )
                          }
                        />
                      );
                    })}
                  </ul>
                  {onlineResults.length > 0 && trimmed.length >= 2 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-4 text-[12.5px] text-white/50 md:px-6">
                      <span>{t("search.moreSourcesHint")}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setSourcePickerItem({
                            id: `direct-${trimmed}`,
                            title: trimmed,
                            artist: "",
                            album: "",
                            coverUrl: "",
                            query: trimmed,
                            previewUrl: "",
                          })
                        }
                        className="press inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white/85 hover:bg-white/[0.14]"
                      >
                        {t("search.searchSourcesBtn")}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Song Action Sheet (for ••• menu) */}
      {menuSong && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Actions for ${menuSong.title}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => {
            setMenuSong(null);
            setShowPlaylistPicker(false);
          }}
        >
          <div
            className="w-full max-w-[380px] overflow-hidden rounded-t-[22px] border border-white/15 bg-[#1c1c1e] shadow-2xl sm:rounded-[20px]"
            style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Song header */}
            <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
              <div className="size-12 shrink-0 overflow-hidden rounded-[8px] border border-white/10 bg-surface-2">
                {menuSong.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbUrl(menuSong.coverUrl, 160)} alt="" decoding="async" className="size-full object-cover" />
                ) : (
                  <FallbackCover />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold text-white">{menuSong.title}</p>
                <p className="truncate text-[13px] text-white/55">{menuSong.artist}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuSong(null);
                  setShowPlaylistPicker(false);
                }}
                aria-label="Close menu"
                className="press grid size-8 place-items-center rounded-full bg-white/10 text-white/75"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {showPlaylistPicker ? (
              <div className="divide-y divide-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setShowPlaylistPicker(false)}
                  className="flex w-full items-center gap-2 px-4 py-3 text-left text-[14px] font-medium text-[var(--tint-text)] active:bg-white/[0.06]"
                >
                  <span>← {t("common.back")}</span>
                </button>
                {playlistNames.length === 0 ? (
                  <p className="px-4 py-5 text-center text-[13.5px] text-white/45">
                    {t("track.noOtherPlaylists")}
                  </p>
                ) : (
                  playlistNames.map((name) => (
                    <button
                      key={name}
                      type="button"
                      onClick={() => {
                        onAddToPlaylist(name, menuSong);
                        setMenuSong(null);
                        setShowPlaylistPicker(false);
                      }}
                      className="flex w-full items-center justify-between px-4 py-3.5 text-left text-[15px] text-white hover:bg-white/[0.06] active:bg-white/[0.08]"
                    >
                      <span className="truncate">{name}</span>
                      <span className="text-white/40">+</span>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                <SheetAction
                  label={favoriteIds.has(menuSong.id) ? t("track.undoFavorite") : t("track.favorite")}
                  accent={favoriteIds.has(menuSong.id) ? "text-[#ffd60a]" : undefined}
                  onClick={() => {
                    onToggleFavorite(menuSong);
                    setMenuSong(null);
                  }}
                />
                <SheetAction
                  label={t("track.playNext")}
                  onClick={() => {
                    onPlayNext(menuSong);
                    setMenuSong(null);
                  }}
                />
                <SheetAction
                  label={t("track.addToQueue")}
                  onClick={() => {
                    onAddToQueue(menuSong);
                    setMenuSong(null);
                  }}
                />
                {onGoToArtist && menuSong.artist && (
                  <SheetAction
                    label={t("track.goToArtist")}
                    detail={menuSong.artist}
                    onClick={() => {
                      const target = menuSong;
                      setMenuSong(null);
                      onGoToArtist(target);
                    }}
                  />
                )}
                {onGoToAlbum && (
                  <SheetAction
                    label={t("track.goToAlbum")}
                    detail={
                      menuSong.album && menuSong.album !== "Unknown Album"
                        ? menuSong.album
                        : menuSong.artist
                    }
                    onClick={() => {
                      const target = menuSong;
                      setMenuSong(null);
                      onGoToAlbum(target);
                    }}
                  />
                )}
                <SheetAction
                  label={t("track.addToPlaylist")}
                  onClick={() => setShowPlaylistPicker(true)}
                />
                <SheetAction
                  label={t("track.edit")}
                  onClick={() => {
                    const target = menuSong;
                    setMenuSong(null);
                    onEdit(target);
                  }}
                />
                <SheetAction
                  label={t("track.deleteSong")}
                  danger
                  onClick={() => {
                    const target = menuSong;
                    setMenuSong(null);
                    onDelete(target);
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}
      {dupePrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("dl.dupeDetected")}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setDupePrompt(null)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl border border-white/10 bg-[#1e1e23] p-5 shadow-2xl sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[16px] font-bold text-white">{t("dl.dupeDetected")}</h3>
            <p className="mt-1 text-[13px] text-white/60">
              {dupePrompt.item.artist ? `${dupePrompt.item.artist} — ` : ""}
              {dupePrompt.item.title}
            </p>
            {dupePrompt.matches.length > 0 && (
              <ul className="mt-3 space-y-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-2.5 text-[12px] text-white/75">
                {dupePrompt.matches.map((m, i) => (
                  <li key={`${m.filename}-${i}`} className="truncate">
                    • {m.song.artist} — {m.song.title}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDupePrompt(null)}
                className="press rounded-full border border-white/15 bg-white/[0.06] px-4 py-2 text-[12.5px] font-medium text-white/80 hover:bg-white/[0.12]"
              >
                {t("dl.cancel")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = dupePrompt.item;
                  setDupePrompt(null);
                  setSourcePickerItem(target);
                }}
                className="press rounded-full border border-white/15 bg-white/[0.08] px-4 py-2 text-[12.5px] font-medium text-white hover:bg-white/[0.16]"
              >
                {t("dl.chooseSource")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = dupePrompt.item;
                  setDupePrompt(null);
                  void enqueueOnline(target, undefined, true);
                }}
                className="press rounded-full bg-[var(--tint)] px-4 py-2 text-[12.5px] font-semibold text-white hover:brightness-110"
              >
                {t("dl.downloadAnyway")}
              </button>
            </div>
          </div>
        </div>
      )}
      {sourcePickerItem && (
        <SourcePickerModal
          title={`${sourcePickerItem.artist} — ${sourcePickerItem.title}`}
          query={sourcePickerItem.query}
          expectedDuration={sourcePickerItem.duration}
          onClose={() => setSourcePickerItem(null)}
          onSelect={async (candidate) => {
            await enqueueOnline(sourcePickerItem, candidate.url);
          }}
        />
      )}
    </section>
  );
}

function SearchRow({
  starred = false,
  coverUrl,
  title,
  subtitle,
  roundArtwork = false,
  active = false,
  playing = false,
  canPreview = false,
  previewing = false,
  previewLoading = false,
  previewProgress = 0,
  previewText = "Previewing",
  onClick,
  onSwipePlayNext,
  swipeLabel,
  right,
}: {
  starred?: boolean;
  coverUrl: string;
  title: string;
  subtitle: string;
  roundArtwork?: boolean;
  active?: boolean;
  playing?: boolean;
  canPreview?: boolean;
  previewing?: boolean;
  previewLoading?: boolean;
  previewProgress?: number;
  previewText?: string;
  onClick: () => void;
  onSwipePlayNext?: () => void;
  swipeLabel?: string;
  right?: React.ReactNode;
}) {
  return (
    <li className="relative overflow-hidden">
      <SwipePlayNextRow
        onSwipePlayNext={onSwipePlayNext}
        label={swipeLabel ?? "Play Next"}
        className={`flex items-center pr-3 transition-colors md:pr-6 ${
          previewing ? "bg-white/[0.06]" : "hover:bg-white/[0.04] active:bg-white/[0.07]"
        }`}
      >
        {/* Left gutter for yellow star — matches iOS 26 Apple Music exact alignment */}
        <div className="flex w-[26px] shrink-0 items-center justify-center pl-1 md:w-[30px]">
          {starred && (
            <svg
              className="size-[11px] text-[#ffd60a]"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-label="Favourite"
            >
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
          )}
        </div>

        {/* Clickable main area */}
        <button
          type="button"
          onClick={onClick}
          className="group flex min-w-0 flex-1 items-center py-2.5 text-left"
        >
          <div
            className={`relative size-[54px] shrink-0 overflow-hidden border border-white/[0.08] bg-surface-2 ${
              roundArtwork ? "rounded-full" : "rounded-[8px]"
            }`}
          >
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={thumbUrl(coverUrl, 160)}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
              />
            ) : (
              <FallbackCover round={roundArtwork} />
            )}

            {(playing || previewing) ? (
              <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
                {previewLoading ? (
                  <span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : (
                  <span className="flex h-3.5 items-end gap-[2.5px]">
                    <span className="h-2.5 w-[3px] animate-pulse rounded-full bg-white" />
                    <span className="h-3.5 w-[3px] animate-pulse rounded-full bg-white [animation-delay:140ms]" />
                    <span className="h-2 w-[3px] animate-pulse rounded-full bg-white [animation-delay:280ms]" />
                  </span>
                )}
              </span>
            ) : canPreview ? (
              <span className="absolute bottom-1 right-1 grid size-5 place-items-center rounded-full bg-black/65 text-[9px] text-white backdrop-blur-sm transition-transform group-hover:scale-110 group-hover:bg-[var(--tint)]">
                ▶
              </span>
            ) : null}
          </div>

          <div className="ml-3.5 min-w-0 flex-1 pr-2">
            <p
              className={`truncate text-[16px] leading-[1.25] tracking-[-0.01em] ${
                active || previewing ? "font-medium text-[var(--tint-text)]" : "font-normal text-white"
              }`}
            >
              {title}
            </p>
            <p className="mt-0.5 truncate text-[13.5px] leading-[1.25] text-white/55">
              {previewing ? `${previewText} · ` : ""}
              {subtitle}
            </p>
          </div>
        </button>

        {/* Right accessory */}
        {right && <div className="shrink-0">{right}</div>}
      </SwipePlayNextRow>

      {previewing && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 ml-[26px] h-[2px] bg-white/[0.08] md:ml-[30px]"
        >
          <div
            className="h-full w-full origin-left bg-[var(--tint)] transition-transform duration-200 ease-linear"
            style={{ transform: `scaleX(${Math.max(0.03, previewProgress)})` }}
          />
        </div>
      )}

      {/* Hairline divider aligned with artwork left edge */}
      <div
        aria-hidden
        className="pointer-events-none ml-[26px] border-b border-white/[0.10] md:ml-[30px]"
      />
    </li>
  );
}

function ChevronRight() {
  return (
    <span className="grid size-9 place-items-center text-white/35" aria-hidden>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 6 15 12 9 18" />
      </svg>
    </span>
  );
}

function MoreButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      className="press grid size-9 place-items-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <circle cx="5" cy="12" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="19" cy="12" r="1.8" />
      </svg>
    </button>
  );
}

function OnlineActionButton({
  state,
  task,
  hasPreview = false,
  isPreviewing = false,
  isLoadingPreview = false,
  previewLabel = "Preview",
  stopLabel = "Stop",
  chooseSourceLabel = "Sources",
  addLabel = "Add to Songs",
  onPreview,
  onChooseSource,
  onAdd,
}: {
  state?: "queuing" | "queued";
  task?: DownloadTask;
  hasPreview?: boolean;
  isPreviewing?: boolean;
  isLoadingPreview?: boolean;
  previewLabel?: string;
  stopLabel?: string;
  chooseSourceLabel?: string;
  addLabel?: string;
  onPreview?: () => void;
  onChooseSource?: () => void;
  onAdd: () => void;
}) {
  const isTaskActive =
    task &&
    (task.status === "queued" ||
      task.status === "running" ||
      task.status === "downloading" ||
      task.status === "tagging");
  const isNeedsSelection = task?.status === "needs_selection";
  const isDone = task?.status === "done" || (!task && state === "queued");

  return (
    <div className="flex items-center gap-1.5">
      {hasPreview && onPreview && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPreview();
          }}
          aria-label={isPreviewing ? stopLabel : previewLabel}
          className={`press inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold transition-colors ${
            isPreviewing
              ? "border-[var(--tint)]/50 bg-[var(--tint)]/20 text-[var(--tint-text)]"
              : "border-white/15 bg-white/[0.07] text-white/85 hover:bg-white/[0.15]"
          }`}
        >
          {isLoadingPreview ? (
            <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : (
            <span className="text-[9.5px] leading-none">{isPreviewing ? "❚❚" : "▶"}</span>
          )}
          <span>{isPreviewing ? stopLabel : previewLabel}</span>
        </button>
      )}

      {!isDone && !isTaskActive && onChooseSource && (
        <button
          type="button"
          disabled={state === "queuing"}
          onClick={(e) => {
            e.stopPropagation();
            onChooseSource();
          }}
          aria-label={chooseSourceLabel}
          title={chooseSourceLabel}
          className={`press inline-flex h-8 items-center rounded-full border px-2 text-[11px] font-medium disabled:opacity-50 sm:px-2.5 sm:text-[11.5px] ${
            isNeedsSelection
              ? "border-amber-400/40 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25"
              : "border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/[0.14] hover:text-white"
          }`}
        >
          {chooseSourceLabel}
        </button>
      )}

      {isDone ? (
        <span
          aria-label={addLabel}
          className="grid size-8 place-items-center text-[var(--success)]"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </span>
      ) : isTaskActive ? (
        <span
          aria-label={task.status}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--tint)]/15 px-2.5 text-[11.5px] font-semibold tabular text-[var(--tint-text)]"
        >
          <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
          <span>{task.progress > 0 ? `${Math.round(task.progress)}%` : "…"}</span>
        </span>
      ) : (
        <button
          type="button"
          disabled={state === "queuing"}
          onClick={(e) => {
            e.stopPropagation();
            onAdd();
          }}
          aria-label={addLabel}
          title={addLabel}
          className="press grid size-8 place-items-center rounded-full bg-[var(--tint)] text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-50"
        >
          {state === "queuing" ? (
            <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M9 18V5l10-2v7" />
              <circle cx="6" cy="18" r="3" />
              <path d="M19 14v6" />
              <path d="M16 17h6" />
            </svg>
          )}
        </button>
      )}
    </div>
  );
}

function FallbackCover({ round = false }: { round?: boolean }) {
  return (
    <div
      className={`grid size-full place-items-center bg-white/[0.06] text-white/30 ${
        round ? "rounded-full" : ""
      }`}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 17.5V5.5l11-2v12" />
        <circle cx="6.5" cy="17.5" r="2.5" />
        <circle cx="17.5" cy="15.5" r="2.5" />
      </svg>
    </div>
  );
}

function SheetAction({
  label,
  detail,
  onClick,
  danger = false,
  accent,
}: {
  label: string;
  detail?: string;
  onClick: () => void;
  danger?: boolean;
  accent?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-[15px] transition-colors hover:bg-white/[0.06] active:bg-white/[0.08] ${
        danger ? "text-[var(--danger)]" : accent ?? "text-white"
      }`}
    >
      <span className="truncate">{label}</span>
      {detail && (
        <span className="max-w-[50%] shrink-0 truncate text-[13px] text-white/45">
          {detail} ›
        </span>
      )}
    </button>
  );
}

export default memo(SearchView);
