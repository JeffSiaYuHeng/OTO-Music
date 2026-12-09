'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Song } from '../types';
import { fmtTime } from '@/lib/client';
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
  onAddToPlaylist?: (playlistName: string, song: Song) => void;
}

/**
 * The middle pane: a dense, scrollable track table.
 * Mirrors Apple Music's row rhythm — 44px row, number column, artwork, title +
 * subtitle stacked, duration and overflow menu on the right.
 */
export default function TrackList({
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
  onAddToPlaylist,
}: TrackListProps) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('default');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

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
    library: 'Library',
    download: 'Add Music',
    recent: 'Recently Added',
    artists: 'Artists',
    albums: 'Albums',
    songs: 'Songs',
  }[view];

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Tracks">
      <header className="shrink-0 border-b border-[var(--sep)] px-4 pb-3 md:px-6" style={{ paddingTop: 'max(var(--space-4), env(safe-area-inset-top))' }}>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <h1 className="t-title-1 truncate font-bold">{heading}</h1>
            <p className="t-caption tabular mt-0.5 text-label-3">
              {visible.length} {visible.length === 1 ? 'song' : 'songs'}
              {playlist ? (
                <>
                  {' · '}
                  <button onClick={onClearPlaylist} className="text-accent-text hover:underline">
                    clear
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
            <div className="relative shrink-0">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label="Sort tracks"
                className="t-subheadline h-9 appearance-none rounded-[11px] border border-white/[0.07] bg-white/[0.08] pl-3 pr-7 font-medium text-label outline-none transition-colors hover:bg-white/[0.12] focus:border-white/25"
              >
                <option value="default">Default</option>
                <option value="title">Title</option>
                <option value="artist">Artist</option>
                <option value="album">Album</option>
                <option value="year">Year</option>
                <option value="duration">Time</option>
              </select>
              <svg
                className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-label-3"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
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

          <div ref={scrollRef} className="no-scrollbar md:scrollbar-thin flex-1 overflow-y-auto">
            <ul role="list" className="cascade pb-36 md:pb-28">
              {visible.map((song, index) => {
                const active = song.id === currentId;
                return (
                  <li key={song.id} style={{ ["--i" as string]: Math.min(index, 12) }} className="group relative">
                    <div
                      className={`flex items-center gap-3 border-b border-white/[0.06] px-4 py-2 transition-colors duration-[var(--dur-fast)] md:border-0 md:px-6 md:py-[6px] ${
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
                            src={song.coverUrl}
                            alt=""
                            loading="lazy"
                            className="size-10 shrink-0 rounded-[var(--r-xs)] object-cover"
                          />
                        ) : (
                          <span className="grid size-10 shrink-0 place-items-center rounded-[var(--r-xs)] bg-surface-2 text-label-4">
                            ♪
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className={`t-subheadline block truncate ${active ? 'text-accent-text' : 'text-label'}`}>
                            {song.title}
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
                          className="press rounded-[var(--r-xs)] px-1 text-label-3 opacity-0 transition-opacity duration-[var(--dur-fast)] hover:text-label group-hover:opacity-100 group-focus-within:opacity-100"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
                        </button>
                      </div>
                    </div>

                    {menuFor === song.id && (
                      <div
                        role="menu"
                        className="oto-glass absolute right-6 top-full z-20 w-48 overflow-hidden rounded-[var(--r-md)] py-1"
                      >
                        {[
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
                            className="t-caption block w-full px-3 py-1.5 text-left text-label-2 hover:bg-label-4 hover:text-label"
                          >
                            {item.label}
                          </button>
                        ))}
                        {playlistNames.length > 0 && onAddToPlaylist && (
                          <div className="my-1 border-y border-[var(--sep)] py-1">
                            <p className="t-caption-2 px-3 py-0.5 text-label-3">Add to Playlist</p>
                            {playlistNames.map((pl) => (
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
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
