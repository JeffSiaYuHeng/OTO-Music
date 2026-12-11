"use client";

import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { Song } from "../types";
import { fmtTime, thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { useOffline } from "@/lib/offline";
import { useToast } from "../Toast";
import type { LibraryView } from "./Sidebar";
import SwipePlayNextRow from "./SwipePlayNextRow";

type SortKey = "default" | "title" | "artist" | "album" | "year" | "duration";

interface TrackListProps {
  songs: Song[];
  view: LibraryView;
  playlist: string | null;
  subtitle?: string;
  userName?: string;
  currentId?: string;
  playing: boolean;
  onPlay: (song: Song, context?: Song[]) => void;
  onPlayAll?: (list: Song[]) => void;
  onShuffleList?: (list: Song[]) => void;
  onEdit: (song: Song) => void;
  onDelete: (song: Song) => void;
  onEnrich: (song: Song) => void;
  onClearPlaylist: () => void;
  onBack?: () => void;
  playlistNames?: string[];
  isCustomPlaylist?: boolean;
  canManagePlaylist?: boolean;
  onAddToPlaylist?: (playlistName: string, song: Song) => void;
  onRemoveFromPlaylist?: (song: Song) => void;
  onRenamePlaylist?: (newName: string) => void;
  onDeletePlaylist?: () => void;
  onPlayNext?: (song: Song) => void;
  onAddToQueue?: (song: Song) => void;
  onGoToArtist?: (song: Song) => void;
  onGoToAlbum?: (song: Song) => void;
  favoriteIds?: Set<string>;
  onToggleFavorite?: (song: Song) => void;
}

const SORT_KEYS: ReadonlyArray<readonly [SortKey, string]> = [
  ["default", "track.sortDefault"],
  ["title", "track.sortTitle"],
  ["artist", "track.sortArtist"],
  ["album", "track.sortAlbum"],
  ["year", "track.sortYear"],
  ["duration", "track.sortDuration"],
];

function fmtTotalDuration(songs: Song[]): string {
  const totalSec = songs.reduce((sum, s) => sum + (s.duration || 0), 0);
  if (totalSec <= 0) return "";
  const totalMin = Math.round(totalSec / 60);
  if (totalMin < 60) return `${totalMin} min`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

/**
 * Apple Music iOS 26 style Songs & Playlist view (clean solid dark header —
 * no blurry top graphic), paired with a fixed-height virtualized track list
 * so libraries of 1,000+ songs stay 60/120fps on mobile and desktop.
 */
function TrackList({
  songs,
  view,
  playlist,
  subtitle,
  userName,
  currentId,
  playing,
  onPlay,
  onPlayAll,
  onShuffleList,
  onEdit,
  onDelete,
  onEnrich,
  onClearPlaylist,
  onBack,
  playlistNames = [],
  isCustomPlaylist = false,
  canManagePlaylist = false,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onPlayNext,
  onAddToQueue,
  onGoToArtist,
  onGoToAlbum,
  favoriteIds,
  onToggleFavorite,
}: TrackListProps) {
  const { t } = useLanguage();
  const toast = useToast();
  const {
    isOnline,
    pinnedIds,
    cachedIds,
    downloadingIds,
    batchProgress,
    togglePinSong,
    pinSongs,
    removeSongs,
  } = useOffline();
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = useState<SortKey>("default");
  const [sortOpen, setSortOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [menuSong, setMenuSong] = useState<Song | null>(null);
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const ROW_HEIGHT = 62;
  const OVERSCAN = 12;
  const [viewportH, setViewportH] = useState(720);
  const [heroH, setHeroH] = useState(210);
  const [scrollTop, setScrollTop] = useState(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    setRenaming(false);
    setRenameDraft(playlist ?? "");
    setQuery("");
    setSearchOpen(false);
    setHeaderMenuOpen(false);
    setSortOpen(false);
  }, [playlist, view]);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  const hasSongs = songs.length > 0;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setViewportH(el.clientHeight || 720);
    if (heroRef.current) setHeroH(heroRef.current.offsetHeight || 210);

    const onScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (scrollRef.current) setScrollTop(scrollRef.current.scrollTop);
      });
    };

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            if (scrollRef.current) setViewportH(scrollRef.current.clientHeight || 720);
            if (heroRef.current) setHeroH(heroRef.current.offsetHeight || 210);
          })
        : null;

    el.addEventListener("scroll", onScroll, { passive: true });
    ro?.observe(el);
    if (heroRef.current) ro?.observe(heroRef.current);

    return () => {
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [hasSongs, searchOpen, renaming]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [view, playlist, sort, query]);

  useEffect(() => {
    if (!sortOpen && !headerMenuOpen) return;
    const onDown = () => {
      setSortOpen(false);
      setHeaderMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSortOpen(false);
        setHeaderMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [sortOpen, headerMenuOpen]);

  const deferredQuery = useDeferredValue(query);

  const visible = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    const rows = needle
      ? songs.filter((s) => `${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(needle))
      : [...songs];

    switch (sort) {
      case "title":
        rows.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case "artist":
        rows.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
        break;
      case "album":
        rows.sort(
          (a, b) =>
            a.album.localeCompare(b.album) ||
            (a.trackNumber ?? 0) - (b.trackNumber ?? 0) ||
            a.title.localeCompare(b.title),
        );
        break;
      case "year":
        rows.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.artist.localeCompare(b.artist));
        break;
      case "duration":
        rows.sort((a, b) => b.duration - a.duration);
        break;
      default:
        if (view === "recent") rows.sort((a, b) => b.addedAt - a.addedAt);
        break;
    }
    return rows;
  }, [songs, deferredQuery, sort, view]);

  const heading =
    playlist === "Favourite Songs"
      ? t("nav.favorites")
      : (playlist ??
        ({
          home: t("nav.home"),
          search: t("nav.search"),
          library: t("nav.library"),
          offline: t("offline.navLabel"),
          download: t("nav.addMusic"),
          recent: t("nav.recent"),
          artists: t("nav.artists"),
          albums: t("nav.albums"),
          songs: t("nav.songs"),
          account: t("nav.account"),
        }[view] ?? "OTO Music"));

  const isFavourites = playlist === "Favourite Songs";
  const ownerLine = subtitle ?? userName ?? "OTO Music";
  const durLabel = useMemo(() => fmtTotalDuration(visible), [visible]);
  const sortOptions = useMemo(
    () => SORT_KEYS.map(([val, key]) => [val, t(key)] as const),
    [t],
  );
  const metaLine = `${visible.length === 1 ? t("track.songTotal") : t("track.songsTotal", { count: visible.length.toLocaleString() })}${durLabel ? ` · ${durLabel}` : ""}`;
  const compactBarVisible = scrollTop > Math.max(84, heroH - 96);

  const handleBack = () => {
    if (onBack) onBack();
    else onClearPlaylist();
  };

  const allVisiblePinned =
    visible.length > 0 && visible.every((s) => pinnedIds.has(s.id));

  const handleBatchOffline = async () => {
    if (visible.length === 0 || batchProgress) return;
    if (allVisiblePinned) {
      await removeSongs(visible);
      toast(t("offline.toastBatchRemoved"), "info");
      return;
    }
    const count = await pinSongs(visible);
    if (count > 0) {
      toast(t("offline.toastBatchDone", { count }), "success");
    }
  };

  const handlePlayAll = () => {
    if (visible.length === 0) return;
    if (onPlayAll) onPlayAll(visible);
    else onPlay(visible[0], visible);
  };

  const handleShuffle = () => {
    if (visible.length === 0) return;
    if (onShuffleList) {
      onShuffleList(visible);
      return;
    }
    const copy = [...visible];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    onPlay(copy[0], copy);
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-base" aria-label={heading}>
      {/* Sticky Top Navigation Bar — clean solid dark surface, NO blurred top graphic */}
      <header
        className={`relative z-20 shrink-0 bg-base px-4 pb-2.5 transition-colors md:px-6 ${
          compactBarVisible ? "border-b border-white/[0.09]" : "border-b border-transparent"
        }`}
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}
      >
        <div className="mx-auto flex w-full max-w-[960px] items-center justify-between gap-3">
          {/* Left circular Back button */}
          <button
            type="button"
            onClick={handleBack}
            aria-label="Back"
            className={`press grid size-[40px] shrink-0 place-items-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white/90 transition-colors hover:bg-white/[0.14] ${
              playlist || onBack ? "" : "md:invisible"
            }`}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>

          {/* Compact title fades in once hero scrolls past */}
          <div
            className={`min-w-0 flex-1 text-center transition-all duration-200 ${
              compactBarVisible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-1 opacity-0"
            }`}
          >
            <p className="inline-flex max-w-full items-center justify-center gap-1.5 truncate text-[15px] font-semibold text-white">
              <span className="truncate">{heading}</span>
              {isFavourites && (
                <svg className="size-3 shrink-0 text-white/90" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              )}
            </p>
          </div>

          {/* Right pill group: [Search | More •••] */}
          <div className="relative flex h-[40px] shrink-0 items-center rounded-full border border-white/[0.14] bg-white/[0.08] px-1">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => {
                  if (v) setQuery("");
                  return !v;
                });
              }}
              aria-label="Filter songs"
              aria-pressed={searchOpen}
              className={`press grid size-8 place-items-center rounded-full transition-colors ${
                searchOpen || query ? "bg-white/15 text-white" : "text-white/85 hover:bg-white/10"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="7" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
            </button>

            <span className="mx-0.5 h-4 w-px bg-white/[0.12]" aria-hidden />

            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setSortOpen(false);
                setHeaderMenuOpen((v) => !v);
              }}
              aria-label="List options"
              aria-expanded={headerMenuOpen}
              className={`press grid size-8 place-items-center rounded-full transition-colors ${
                headerMenuOpen ? "bg-white/15 text-white" : "text-white/85 hover:bg-white/10"
              }`}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>

            {/* Header ••• dropdown menu */}
            {headerMenuOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                role="menu"
                className="absolute right-0 top-[calc(100%+8px)] z-40 w-48 overflow-hidden rounded-[16px] border border-white/15 bg-[#1c1c1e] p-1 text-white shadow-2xl"
              >
                <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/40">
                  {t("track.sort")}
                </p>
                {sortOptions.map(([val, label]) => {
                  const selected = sort === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      onClick={() => {
                        setSort(val);
                        setHeaderMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-[11px] px-3 py-2 text-left text-[13.5px] transition-colors ${
                        selected ? "bg-white/14 font-semibold text-white" : "text-white/80 hover:bg-white/10"
                      }`}
                    >
                      <span>{label}</span>
                      {selected && (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </button>
                  );
                })}

                {canManagePlaylist && (onRenamePlaylist || onDeletePlaylist) && (
                  <div className="mt-1 border-t border-white/10 pt-1">
                    {onRenamePlaylist && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          setRenameDraft(playlist ?? "");
                          setRenaming(true);
                        }}
                        className="flex w-full items-center rounded-[11px] px-3 py-2 text-left text-[13.5px] text-white/85 hover:bg-white/10"
                      >
                        {t("track.renamePlaylist")}
                      </button>
                    )}
                    {onDeletePlaylist && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setHeaderMenuOpen(false);
                          onDeletePlaylist();
                        }}
                        className="flex w-full items-center rounded-[11px] px-3 py-2 text-left text-[13.5px] text-[var(--danger)] hover:bg-white/10"
                      >
                        {t("track.deletePlaylist")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Scroll Container: Clean Hero + Virtualized Track Rows */}
      <div ref={scrollRef} className="no-scrollbar md:scrollbar-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="mx-auto w-full max-w-[960px]">
          {/* Centered Apple Music Hero (clean solid dark, NO blurred background) */}
          <div ref={heroRef} className="px-4 pb-5 pt-3 text-center md:px-6 md:pt-4">
            {renaming && canManagePlaylist && onRenamePlaylist ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = renameDraft.trim();
                  if (trimmed && trimmed !== playlist) onRenamePlaylist(trimmed);
                  setRenaming(false);
                }}
                className="mx-auto flex max-w-sm items-center justify-center gap-2"
              >
                <input
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setRenaming(false);
                      setRenameDraft(playlist ?? "");
                    }
                  }}
                  aria-label="Playlist name"
                  className="h-10 min-w-0 flex-1 rounded-full border border-white/25 bg-white/[0.08] px-4 text-center text-[17px] font-semibold text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={!renameDraft.trim()}
                  className="press h-10 rounded-full bg-white px-4 text-[13px] font-semibold text-black disabled:opacity-40"
                >
                  {t("common.save")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenaming(false);
                    setRenameDraft(playlist ?? "");
                  }}
                  className="press h-10 rounded-full bg-white/[0.1] px-3 text-[13px] text-white/80"
                >
                  {t("common.cancel")}
                </button>
              </form>
            ) : (
              <h1 className="inline-flex max-w-full items-center justify-center gap-1.5 text-[24px] font-bold leading-tight tracking-[-0.025em] text-white md:text-[28px]">
                <span className="truncate">{heading}</span>
                {isFavourites && (
                  <svg className="size-[16px] shrink-0 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                )}
              </h1>
            )}

            <p className="mt-1 truncate text-[16px] font-normal text-white/80">
              {ownerLine}
            </p>
            <p className="tabular mt-0.5 text-[13px] font-medium text-white/45">
              {metaLine}
              {sort !== "default" ? ` · ${t("track.sortedBy", { label: sortOptions.find(([k]) => k === sort)?.[1] ?? "" })}` : ""}
            </p>

            {/* Centered 3-piece Action Row: [Shuffle Circle] [Wide White Play Pill] [Sort Circle] */}
            <div className="relative mt-5 flex items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={handleShuffle}
                disabled={visible.length === 0}
                aria-label="Shuffle play"
                title="Shuffle"
                className="press grid size-[48px] shrink-0 place-items-center rounded-full bg-white/[0.12] text-white transition-colors hover:bg-white/[0.18] disabled:opacity-35"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="16 3 21 3 21 8" />
                  <line x1="4" y1="20" x2="21" y2="3" />
                  <polyline points="21 16 21 21 16 21" />
                  <line x1="15" y1="15" x2="21" y2="21" />
                  <line x1="4" y1="4" x2="9" y2="9" />
                </svg>
              </button>

              <button
                type="button"
                onClick={handlePlayAll}
                disabled={visible.length === 0}
                className="press flex h-[48px] min-w-[176px] items-center justify-center gap-2 rounded-full bg-white px-8 text-[16px] font-semibold text-black shadow-sm transition-transform hover:bg-white/90 active:scale-[0.98] disabled:opacity-40"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <polygon points="6,4 20,12 6,20" />
                </svg>
                <span>{t("track.playAll")}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleBatchOffline()}
                disabled={visible.length === 0 || Boolean(batchProgress)}
                aria-label={allVisiblePinned ? t("offline.allPinned") : t("offline.pinAll")}
                title={allVisiblePinned ? t("offline.allPinned") : t("offline.pinAll")}
                className={`press grid size-[48px] shrink-0 place-items-center rounded-full transition-colors disabled:opacity-35 ${
                  allVisiblePinned
                    ? "bg-[color-mix(in_srgb,var(--success)_24%,transparent)] text-[var(--success)] hover:bg-[color-mix(in_srgb,var(--success)_32%,transparent)]"
                    : "bg-white/[0.12] text-white hover:bg-white/[0.18]"
                }`}
              >
                {batchProgress ? (
                  <span className="tabular text-[11px] font-bold text-[var(--tint-text)]">
                    {batchProgress.done}/{batchProgress.total}
                  </span>
                ) : allVisiblePinned ? (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <polyline points="8.5 12.5 11 15 15.5 9.5" />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7.5v7" />
                    <polyline points="9 12 12 15 15 12" />
                  </svg>
                )}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setHeaderMenuOpen(false);
                    setSortOpen((v) => !v);
                  }}
                  aria-label="Sort tracks"
                  aria-expanded={sortOpen}
                  title="Sort tracks"
                  className={`press grid size-[48px] shrink-0 place-items-center rounded-full transition-colors ${
                    sort !== "default" || sortOpen
                      ? "bg-white/[0.22] text-white"
                      : "bg-white/[0.12] text-white hover:bg-white/[0.18]"
                  }`}
                >
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 5v14" />
                    <path d="m17 14-5 5-5-5" />
                  </svg>
                </button>

                {sortOpen && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    role="listbox"
                    aria-label="Sort order"
                    className="absolute right-0 top-[calc(100%+8px)] z-40 w-44 overflow-hidden rounded-[16px] border border-white/15 bg-[#1c1c1e] p-1 text-left text-white shadow-2xl"
                  >
                    {sortOptions.map(([val, label]) => {
                      const selected = sort === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            setSort(val);
                            setSortOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-[11px] px-3 py-2 text-left text-[13.5px] transition-colors ${
                            selected ? "bg-white/14 font-semibold text-white" : "text-white/80 hover:bg-white/10"
                          }`}
                        >
                          <span>{label}</span>
                          {selected && (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 6 9 17 4 12" />
                            </svg>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Optional collapsible inline filter input */}
            {searchOpen && (
              <div className="mx-auto mt-4 flex h-[40px] max-w-md items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.08] px-3.5 focus-within:border-white/30">
                <svg className="size-4 shrink-0 text-white/55" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setQuery("");
                      setSearchOpen(false);
                    }
                  }}
                  placeholder={t("track.findIn", { title: heading })}
                  style={{ outline: "none" }}
                  className="min-w-0 flex-1 bg-transparent text-[15px] text-white placeholder:text-white/40 [&::-webkit-search-cancel-button]:hidden"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear filter"
                    className="grid size-5 shrink-0 place-items-center rounded-full bg-white/20 text-black"
                  >
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Top full hairline divider right above track #1 */}
          <div className="ml-[24px] border-t border-white/[0.11] md:ml-[30px]" />

          {visible.length === 0 ? (
            <div className="px-6 py-20 text-center">
              <p className="text-[15px] text-white/45">
                {songs.length === 0
                  ? t("track.empty")
                  : t("track.noMatch", { query: query.trim() })}
              </p>
            </div>
          ) : (
            (() => {
              const total = visible.length;
              const listScroll = Math.max(0, scrollTop - heroH);
              const startIndex = Math.max(0, Math.floor(listScroll / ROW_HEIGHT) - OVERSCAN);
              const visibleCount = Math.ceil(viewportH / ROW_HEIGHT) + OVERSCAN * 2;
              const endIndex = Math.min(total, startIndex + visibleCount);
              const topPad = startIndex * ROW_HEIGHT;
              const bottomPad = Math.max(0, (total - endIndex) * ROW_HEIGHT);
              const slice = visible.slice(startIndex, endIndex);

              return (
                <ul role="list" className="pb-40 md:pb-28">
                  {topPad > 0 && <li aria-hidden style={{ height: topPad }} />}
                  {slice.map((song) => {
                    const active = song.id === currentId;
                    const isStarred = isFavourites || Boolean(favoriteIds?.has(song.id));
                    const isCached = cachedIds.has(song.id);
                    const isCaching = downloadingIds.has(song.id);
                    const unavailableOffline = !isOnline && !isCached;

                    return (
                      <li
                        key={song.id}
                        style={{ contain: "layout style paint" }}
                        className={`group relative h-[62px] overflow-hidden ${unavailableOffline ? "opacity-40" : ""}`}
                      >
                        <SwipePlayNextRow
                          onSwipePlayNext={
                            onPlayNext && !unavailableOffline ? () => onPlayNext(song) : undefined
                          }
                          label={t("track.playNext")}
                          className={`flex h-full items-center pr-3 transition-colors duration-[var(--dur-fast)] md:pr-5 ${
                            active
                              ? "bg-white/[0.08]"
                              : "hover:bg-white/[0.04] active:bg-white/[0.07]"
                          }`}
                        >
                          {/* Left star gutter — aligns all covers on a razor-straight column */}
                          <div className="flex w-[24px] shrink-0 items-center justify-center pl-1 md:w-[30px]">
                            {isStarred && (
                              <svg
                                className={`size-[10px] ${
                                  isFavourites ? "text-white/55" : "text-[#ffd60a]"
                                }`}
                                viewBox="0 0 24 24"
                                fill="currentColor"
                                aria-label="Favourite"
                              >
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                            )}
                          </div>

                          {/* Clickable main track target */}
                          <button
                            type="button"
                            onClick={() => onPlay(song, visible)}
                            aria-label={`${active && playing ? "Pause" : "Play"} ${song.title} by ${song.artist}`}
                            className="flex h-full min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <div className="relative size-[48px] shrink-0 overflow-hidden rounded-[7px] border border-white/[0.08] bg-surface-2">
                              {song.coverUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={thumbUrl(song.coverUrl, 160)}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                  className="size-full object-cover"
                                />
                              ) : (
                                <span className="grid size-full place-items-center text-white/35">♪</span>
                              )}
                              {active && playing && (
                                <span className="absolute inset-0 flex items-center justify-center bg-black/45">
                                  <span className="flex h-3.5 items-end gap-[2.5px]">
                                    <span className="h-2.5 w-[2.5px] animate-pulse rounded-full bg-white" />
                                    <span className="h-3.5 w-[2.5px] animate-pulse rounded-full bg-white [animation-delay:140ms]" />
                                    <span className="h-2 w-[2.5px] animate-pulse rounded-full bg-white [animation-delay:280ms]" />
                                  </span>
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1 pr-2">
                              <p
                                className={`truncate text-[15.5px] leading-[1.25] tracking-[-0.01em] ${
                                  active ? "font-medium text-[var(--tint-text)]" : "font-normal text-white"
                                }`}
                              >
                                {song.title}
                              </p>
                              <p className="mt-0.5 truncate text-[13.5px] leading-[1.25] text-white/50">
                                {song.artist}
                              </p>
                            </div>
                          </button>

                          {/* Offline status indicator + Desktop-only album & duration columns */}
                          {isCaching ? (
                            <span
                              title={t("offline.downloading")}
                              className="mr-1.5 inline-flex size-4 shrink-0 animate-pulse items-center justify-center rounded-full bg-[var(--tint)]/20 text-[10px] font-bold text-[var(--tint-text)]"
                            >
                              ↓
                            </span>
                          ) : isCached ? (
                            <span
                              title={t("offline.navLabel")}
                              className="mr-1.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--success)_20%,transparent)] text-[10px] font-bold text-[var(--success)]"
                            >
                              ✓
                            </span>
                          ) : null}
                          <span className="hidden w-48 shrink-0 truncate pr-4 text-[13px] text-white/45 lg:block">
                            {song.album !== "Unknown Album" ? song.album : ""}
                          </span>
                          <span className="tabular hidden w-12 shrink-0 pr-2 text-right text-[13px] text-white/45 md:inline-block">
                            {fmtTime(song.duration)}
                          </span>

                          {/* Right ••• action trigger */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowPlaylistPicker(false);
                              setMenuSong(song);
                            }}
                            aria-label={`More actions for ${song.title}`}
                            className="press grid size-9 shrink-0 place-items-center rounded-full text-white/65 transition-colors hover:bg-white/10 hover:text-white"
                          >
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                              <circle cx="5" cy="12" r="1.75" />
                              <circle cx="12" cy="12" r="1.75" />
                              <circle cx="19" cy="12" r="1.75" />
                            </svg>
                          </button>
                        </SwipePlayNextRow>

                        {/* Hairline divider aligned cleanly to text left edge (Apple Music style) */}
                        <div
                          aria-hidden
                          className="pointer-events-none absolute inset-x-0 bottom-0 ml-[84px] border-b border-white/[0.09] md:ml-[90px]"
                        />
                      </li>
                    );
                  })}
                  {bottomPad > 0 && <li aria-hidden style={{ height: bottomPad }} />}
                </ul>
              );
            })()
          )}
        </div>
      </div>

      {/* Track Action Sheet (bottom sheet on mobile, centered modal on desktop — never clipped) */}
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
            {/* Track summary header */}
            <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
              <div className="size-12 shrink-0 overflow-hidden rounded-[8px] border border-white/10 bg-surface-2">
                {menuSong.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={thumbUrl(menuSong.coverUrl, 160)}
                    alt=""
                    decoding="async"
                    className="size-full object-cover"
                  />
                ) : (
                  <span className="grid size-full place-items-center text-white/35">♪</span>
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
                aria-label="Close actions"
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
                {playlistNames.filter((pl) => pl !== playlist).length === 0 ? (
                  <p className="px-4 py-5 text-center text-[13.5px] text-white/45">
                    {t("track.noOtherPlaylists")}
                  </p>
                ) : (
                  playlistNames
                    .filter((pl) => pl !== playlist)
                    .map((pl) => (
                      <button
                        key={pl}
                        type="button"
                        onClick={() => {
                          onAddToPlaylist?.(pl, menuSong);
                          setMenuSong(null);
                          setShowPlaylistPicker(false);
                        }}
                        className="flex w-full items-center justify-between px-4 py-3.5 text-left text-[15px] text-white hover:bg-white/[0.06] active:bg-white/[0.08]"
                      >
                        <span className="truncate">{pl}</span>
                        <span className="text-white/40">+</span>
                      </button>
                    ))
                )}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {onToggleFavorite && (
                  <SheetItem
                    label={favoriteIds?.has(menuSong.id) ? t("track.undoFavorite") : t("track.favorite")}
                    accent={favoriteIds?.has(menuSong.id) ? "text-[#ffd60a]" : undefined}
                    onClick={() => {
                      onToggleFavorite(menuSong);
                      setMenuSong(null);
                    }}
                  />
                )}
                <SheetItem
                  label={
                    downloadingIds.has(menuSong.id)
                      ? t("offline.downloading")
                      : pinnedIds.has(menuSong.id)
                        ? t("offline.unpinSong")
                        : t("offline.pinSong")
                  }
                  accent={pinnedIds.has(menuSong.id) ? "text-[var(--success)]" : undefined}
                  onClick={async () => {
                    const target = menuSong;
                    setMenuSong(null);
                    const res = await togglePinSong(target);
                    if (res === "pinned") toast(t("offline.toastPinned", { title: target.title }), "success");
                    else if (res === "removed") toast(t("offline.toastRemoved", { title: target.title }), "info");
                  }}
                />
                {onPlayNext && (
                  <SheetItem
                    label={t("track.playNext")}
                    onClick={() => {
                      onPlayNext(menuSong);
                      setMenuSong(null);
                    }}
                  />
                )}
                {onAddToQueue && (
                  <SheetItem
                    label={t("track.addToQueue")}
                    onClick={() => {
                      onAddToQueue(menuSong);
                      setMenuSong(null);
                    }}
                  />
                )}
                {onGoToArtist && menuSong.artist && (
                  <SheetItem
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
                  <SheetItem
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
                {onAddToPlaylist && playlistNames.filter((pl) => pl !== playlist).length > 0 && (
                  <SheetItem
                    label={t("track.addToPlaylist")}
                    onClick={() => setShowPlaylistPicker(true)}
                  />
                )}
                {isCustomPlaylist && playlist && playlist !== "Favourite Songs" && onRemoveFromPlaylist && (
                  <SheetItem
                    label={t("track.removeFromNamed", { name: playlist })}
                    onClick={() => {
                      onRemoveFromPlaylist(menuSong);
                      setMenuSong(null);
                    }}
                  />
                )}
                <SheetItem
                  label={t("track.enrich")}
                  onClick={() => {
                    const target = menuSong;
                    setMenuSong(null);
                    onEnrich(target);
                  }}
                />
                <SheetItem
                  label={t("track.edit")}
                  onClick={() => {
                    const target = menuSong;
                    setMenuSong(null);
                    onEdit(target);
                  }}
                />
                <SheetItem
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
    </section>
  );
}

function SheetItem({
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

export default memo(TrackList);
