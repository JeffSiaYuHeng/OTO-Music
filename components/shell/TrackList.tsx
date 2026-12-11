'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { Song } from '../types';
import { fmtTime, thumbUrl } from '@/lib/client';
import type { LibraryView } from './Sidebar';

type SortKey = 'default' | 'title' | 'artist' | 'album' | 'year' | 'duration';

interface TrackListProps {
  songs: Song[];
  view: LibraryView;
  playlist: string | null;
  currentId?: string;
  playing: boolean;
  onPlay: (song: Song) => void;
  onEdit: (song: Song) => void;
  onDelete: (song: Song) => void;
  onEnrich: (song: Song) => void;
  onClearPlaylist: () => void;
  playlistNames?: string[];
  isCustomPlaylist?: boolean;
  canManagePlaylist?: boolean;
  onAddToPlaylist?: (playlistName: string, song: Song) => void;
  onRemoveFromPlaylist?: (song: Song) => void;
  onRenamePlaylist?: (newName: string) => void;
  onDeletePlaylist?: () => void;
  onPlayNext?: (song: Song) => void;
  onAddToQueue?: (song: Song) => void;
  favoriteIds?: Set<string>;
  onToggleFavorite?: (song: Song) => void;
}

/**
 * The middle pane: a dense, scrollable track table.
 * Mirrors Apple Music's row rhythm — 44px row, number column, artwork, title +
 * subtitle stacked, duration and overflow menu on the right.
 */
function TrackList({
  songs,
  view,
  playlist,
  currentId,
  playing,
  onPlay,
  onEdit,
  onDelete,
  onEnrich,
  onClearPlaylist,
  playlistNames = [],
  isCustomPlaylist = false,
  canManagePlaylist = false,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onPlayNext,
  onAddToQueue,
  favoriteIds,
  onToggleFavorite,
}: TrackListProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('default');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');

  useEffect(() => {
    setRenaming(false);
    setRenameDraft(playlist ?? '');
  }, [playlist]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const ROW_HEIGHT = 56;
  const OVERSCAN = 12;
  const [viewportH, setViewportH] = useState(720);
  const [scrollTop, setScrollTop] = useState(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setViewportH(el.clientHeight || 720);
    const onScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (scrollRef.current) setScrollTop(scrollRef.current.scrollTop);
      });
    };
    const ro = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          if (scrollRef.current) setViewportH(scrollRef.current.clientHeight || 720);
        })
      : null;
    el.addEventListener('scroll', onScroll, { passive: true });
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [songs.length === 0]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
      setScrollTop(0);
    }
  }, [view, playlist, sort, query]);

  useEffect(() => {
    if (!sortOpen) return;
    const onDown = () => setSortOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [sortOpen]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    let rows = needle
      ? songs.filter((s) => `${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(needle))
      : [...songs];

    switch (sort) {
      case 'title':
        rows.sort((a, b) => a.title.localeCompare(b.title));
        break;
      case 'artist':
        rows.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
        break;
      case 'album':
        rows.sort(
          (a, b) =>
            a.album.localeCompare(b.album) ||
            (a.trackNumber ?? 0) - (b.trackNumber ?? 0) ||
            a.title.localeCompare(b.title),
        );
        break;
      case 'year':
        rows.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.artist.localeCompare(b.artist));
        break;
      case 'duration':
        rows.sort((a, b) => b.duration - a.duration);
        break;
      default:
        // "Default" is the order the server sent: an imported playlist order
        // when one is saved, otherwise the catalog order. Sorting here would
        // silently discard that, so only the explicitly time-based view sorts.
        if (view === 'recent') rows.sort((a, b) => b.addedAt - a.addedAt);
        break;
    }
    return rows;
  }, [songs, query, sort, view]);

  // Close the row menu on any outside click.
  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [menuFor]);

  const heading = playlist ?? {
    home: 'Home',
    search: 'Search',
    library: 'Library',
    download: 'Add Music',
    recent: 'Recently Added',
    artists: 'Artists',
    albums: 'Albums',
    songs: 'Songs',
    account: 'Account',
  }[view];

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Tracks">
      <header className="shrink-0 border-b border-[var(--sep)] px-4 pb-3 md:px-6" style={{ paddingTop: 'max(var(--space-4), env(safe-area-inset-top))' }}>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            {renaming && canManagePlaylist && onRenamePlaylist ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = renameDraft.trim();
                  if (trimmed && trimmed !== playlist) onRenamePlaylist(trimmed);
                  setRenaming(false);
                }}
                className="flex items-center gap-2"
              >
                <input
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setRenaming(false);
                      setRenameDraft(playlist ?? '');
                    }
                  }}
                  aria-label="Playlist name"
                  className="t-title-2 h-9 min-w-0 rounded-[10px] border border-white/25 bg-white/[0.08] px-3 font-bold text-label outline-none"
                />
                <button
                  type="submit"
                  disabled={!renameDraft.trim()}
                  className="press h-9 rounded-[10px] bg-[var(--tint)] px-3 text-xs font-semibold text-white disabled:opacity-40"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenaming(false);
                    setRenameDraft(playlist ?? '');
                  }}
                  className="press h-9 rounded-[10px] bg-white/[0.08] px-2.5 text-xs font-medium text-label-2 hover:bg-white/[0.12]"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <h1 className="t-title-1 truncate font-bold">{heading}</h1>
            )}
            <p className="t-caption tabular mt-0.5 flex flex-wrap items-center gap-x-1.5 text-label-3">
              <span>
                {visible.length} {visible.length === 1 ? 'song' : 'songs'}
              </span>
              {playlist ? (
                <>
                  <span aria-hidden>·</span>
                  <button onClick={onClearPlaylist} className="text-accent-text hover:underline">
                    clear
                  </button>
                </>
              ) : null}
              {canManagePlaylist && onRenamePlaylist && !renaming ? (
                <>
                  <span aria-hidden>·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameDraft(playlist ?? '');
                      setRenaming(true);
                    }}
                    className="text-label-2 hover:text-label hover:underline"
                  >
                    Rename
                  </button>
                </>
              ) : null}
              {canManagePlaylist && onDeletePlaylist ? (
                <>
                  <span aria-hidden>·</span>
                  <button
                    type="button"
                    onClick={onDeletePlaylist}
                    className="text-[var(--danger)] hover:underline"
                  >
                    Delete playlist
                  </button>
                </>
              ) : null}
            </p>
          </div>

          <div className="flex w-full items-center gap-2.5 md:w-auto">
            <div className="relative min-w-0 flex-1 md:w-56 md:flex-none">
              <svg
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-label-3"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <circle cx="11" cy="11" r="7" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                aria-label="Search tracks"
                className="t-subheadline h-9 w-full rounded-[11px] border border-white/[0.07] bg-white/[0.08] pl-8 pr-3.5 text-label outline-none transition-colors placeholder:text-label-3 focus:border-white/25 focus:bg-white/[0.11]"
              />
            </div>
            <div className="relative shrink-0" onPointerDown={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setSortOpen((v) => !v)}
                aria-haspopup="listbox"
                aria-expanded={sortOpen}
                aria-label="Sort tracks"
                className="t-subheadline press flex h-9 items-center gap-1.5 rounded-[11px] border border-white/[0.07] bg-white/[0.08] px-3 font-medium text-label outline-none transition-colors hover:bg-white/[0.12] focus-visible:border-white/25"
              >
                <span>
                  {{
                    default: 'Default',
                    title: 'Title',
                    artist: 'Artist',
                    album: 'Album',
                    year: 'Year',
                    duration: 'Time',
                  }[sort]}
                </span>
                <svg
                  className={`size-3.5 text-label-3 transition-transform duration-200 ${sortOpen ? 'rotate-180' : ''}`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {sortOpen && (
                <div
                  role="listbox"
                  aria-label="Sort order"
                  className="oto-glass absolute right-0 top-[calc(100%+6px)] z-30 w-40 overflow-hidden rounded-[16px] p-1 text-white"
                  style={{
                    transformOrigin: 'top right',
                    animation: 'oto-menu-in 220ms cubic-bezier(0.32, 0.72, 0, 1) both',
                  }}
                >
                  {(
                    [
                      ['default', 'Default'],
                      ['title', 'Title'],
                      ['artist', 'Artist'],
                      ['album', 'Album'],
                      ['year', 'Year'],
                      ['duration', 'Time'],
                    ] as const
                  ).map(([val, label]) => {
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
                        className={`flex w-full items-center justify-between rounded-[11px] px-3 py-2 text-left text-[13px] transition-colors ${
                          selected ? 'bg-white/14 font-semibold text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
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
        </div>
      </header>

      {visible.length === 0 ? (
        <div className="flex flex-1 items-center justify-center px-6">
          <p className="t-body text-center text-label-3">
            {songs.length === 0
              ? 'Your library is empty. Add music to get started.'
              : 'No songs match that search.'}
          </p>
        </div>
      ) : (
        <>
          <div className="t-caption-2 hidden shrink-0 items-center gap-3 border-b border-[var(--sep)] px-6 py-1.5 uppercase tracking-[var(--tracking-caption)] text-label-3 md:flex">
            <span className="w-6 shrink-0 text-right">#</span>
            <span className="w-10 shrink-0" />
            <span className="min-w-0 flex-1">Song</span>
            <span className="hidden w-52 shrink-0 truncate lg:block">Album</span>
            <span className="w-12 shrink-0 text-right">Time</span>
            <span className="w-6 shrink-0" />
          </div>

          <div ref={scrollRef} className="no-scrollbar md:scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden">
            {(() => {
              const total = visible.length;
              const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
              const visibleCount = Math.ceil(viewportH / ROW_HEIGHT) + OVERSCAN * 2;
              const endIndex = Math.min(total, startIndex + visibleCount);
              const topPad = startIndex * ROW_HEIGHT;
              const bottomPad = Math.max(0, (total - endIndex) * ROW_HEIGHT);
              const slice = visible.slice(startIndex, endIndex);
              return (
            <ul role="list" className="pb-36 md:pb-28">
              {topPad > 0 && <li aria-hidden style={{ height: topPad }} />}
              {slice.map((song, sliceIdx) => {
                const index = startIndex + sliceIdx;
                const active = song.id === currentId;
                return (
                  <li key={song.id} className="group relative h-[56px]">
                    <div
                      className={`flex h-full items-center gap-3 border-b border-white/[0.06] px-4 transition-colors duration-[var(--dur-fast)] md:border-0 md:px-6 ${
                        active ? 'bg-[color-mix(in_srgb,var(--tint)_16%,transparent)]' : 'hover:bg-label-4'
                      }`}
                    >
                      {/*
                        The number column is decorative: the whole row is the play
                        target, so hover-only affordances never become the only way
                        to start a track (keyboard and touch have no hover).
                      */}
                      <span aria-hidden className="t-caption tabular hidden w-6 shrink-0 text-right text-label-3 md:inline-block">
                        {active && playing ? '▶' : index + 1}
                      </span>

                      <button
                        onClick={() => onPlay(song)}
                        aria-label={`${active && playing ? 'Pause' : 'Play'} ${song.title} by ${song.artist}`}
                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[var(--r-xs)] text-left outline-offset-2"
                      >
                        {song.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumbUrl(song.coverUrl, 160)}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="size-10 shrink-0 rounded-[var(--r-xs)] object-cover"
                          />
                        ) : (
                          <span className="grid size-10 shrink-0 place-items-center rounded-[var(--r-xs)] bg-surface-2 text-label-4">
                            ♪
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className={`t-subheadline flex items-center gap-1.5 truncate ${active ? 'text-accent-text' : 'text-label'}`}>
                            <span className="truncate">{song.title}</span>
                            {favoriteIds?.has(song.id) && (
                              <svg className="size-3 shrink-0 text-[var(--tint-text)]" viewBox="0 0 24 24" fill="currentColor" aria-label="Favourited">
                                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                              </svg>
                            )}
                          </span>
                          <span className="t-caption block truncate text-label-3">
                            {song.artist}
                            {song.year ? ` · ${song.year}` : ''}
                          </span>
                        </span>
                      </button>

                      <span className="t-caption hidden w-52 shrink-0 truncate text-label-2 lg:block">
                        {song.album !== 'Unknown Album' ? song.album : '—'}
                      </span>

                      <span className="t-caption tabular hidden w-12 shrink-0 text-right text-label-3 md:inline-block">
                        {fmtTime(song.duration)}
                      </span>

                      <div className="w-6 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuFor(menuFor === song.id ? null : song.id);
                          }}
                          aria-label={`Actions for ${song.title}`}
                          aria-expanded={menuFor === song.id}
                          className="press rounded-[var(--r-xs)] px-1 text-label-3 opacity-70 transition-opacity duration-[var(--dur-fast)] hover:text-label md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
                        </button>
                      </div>
                    </div>

                    {menuFor === song.id && (
                      <div
                        role="menu"
                        className="oto-glass absolute right-6 top-full z-20 w-52 overflow-hidden rounded-[var(--r-md)] py-1"
                      >
                        {(onPlayNext || onAddToQueue) && (
                          <div className="mb-1 border-b border-[var(--sep)] pb-1">
                            {onPlayNext && (
                              <button
                                role="menuitem"
                                onClick={() => {
                                  setMenuFor(null);
                                  onPlayNext(song);
                                }}
                                className="t-caption block w-full px-3 py-1.5 text-left font-medium text-label hover:bg-label-4"
                              >
                                Play Next
                              </button>
                            )}
                            {onAddToQueue && (
                              <button
                                role="menuitem"
                                onClick={() => {
                                  setMenuFor(null);
                                  onAddToQueue(song);
                                }}
                                className="t-caption block w-full px-3 py-1.5 text-left text-label-2 hover:bg-label-4 hover:text-label"
                              >
                                Add to Queue
                              </button>
                            )}
                          </div>
                        )}
                        {[
                          ...(onToggleFavorite
                            ? [
                                {
                                  label: favoriteIds?.has(song.id) ? 'Remove from Favourites' : 'Favourite',
                                  run: () => onToggleFavorite(song),
                                },
                              ]
                            : []),
                          ...(isCustomPlaylist && playlist && playlist !== 'Favourite Songs' && onRemoveFromPlaylist
                            ? [
                                {
                                  label: `Remove from “${playlist}”`,
                                  run: () => onRemoveFromPlaylist(song),
                                },
                              ]
                            : []),
                          { label: 'Enrich metadata', run: () => onEnrich(song) },
                          { label: 'Edit tags', run: () => onEdit(song) },
                        ].map((item) => (
                          <button
                            key={item.label}
                            role="menuitem"
                            onClick={() => {
                              setMenuFor(null);
                              item.run();
                            }}
                            className="t-caption block w-full truncate px-3 py-1.5 text-left text-label-2 hover:bg-label-4 hover:text-label"
                          >
                            {item.label}
                          </button>
                        ))}
                        {playlistNames.filter((pl) => pl !== playlist).length > 0 && onAddToPlaylist && (
                          <div className="my-1 border-y border-[var(--sep)] py-1">
                            <p className="t-caption-2 px-3 py-0.5 text-label-3">Add to Playlist</p>
                            {playlistNames
                              .filter((pl) => pl !== playlist)
                              .map((pl) => (
                                <button
                                  key={pl}
                                  role="menuitem"
                                  onClick={() => {
                                    setMenuFor(null);
                                    onAddToPlaylist(pl, song);
                                  }}
                                  className="t-caption block w-full truncate px-3 py-1 text-left text-label-2 hover:bg-label-4 hover:text-label"
                                >
                                  + {pl}
                                </button>
                              ))}
                          </div>
                        )}
                        <button
                          role="menuitem"
                          onClick={() => {
                            setMenuFor(null);
                            onDelete(song);
                          }}
                          className="t-caption block w-full px-3 py-1.5 text-left text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_14%,transparent)]"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
              {bottomPad > 0 && <li aria-hidden style={{ height: bottomPad }} />}
            </ul>
              );
            })()}
          </div>
        </>
      )}
    </section>
  );
}

export default memo(TrackList);
