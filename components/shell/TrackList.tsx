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
        if (view === 'recent') rows.sort((a, b) => b.addedAt - a.addedAt);
        else if (view === 'albums')
          rows.sort((a, b) => a.album.localeCompare(b.album) || (a.trackNumber ?? 0) - (b.trackNumber ?? 0));
        else if (view === 'artists') rows.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
        else rows.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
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

  // LibraryView covers every route the app can show, so the map must too —
  // a missing key made `heading` undefined on Home and Download.
  const HEADINGS: Record<LibraryView, string> = {
    home: 'Home',
    library: 'Library',
    recent: 'Recently Added',
    artists: 'Artists',
    albums: 'Albums',
    songs: 'Songs',
    download: 'Add & Download',
  };
  const heading = playlist ?? HEADINGS[view];

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Tracks">
      <header
        className="shrink-0 border-b border-[var(--sep)] px-4 pb-2.5 sm:px-6 sm:pb-3"
        style={{ paddingTop: 'max(var(--space-4), env(safe-area-inset-top))' }}
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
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

          <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search"
              aria-label="Search tracks"
              className="t-subheadline min-w-0 flex-1 rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-2.5 py-1.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)] sm:w-56 sm:flex-none"
            />
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              aria-label="Sort tracks"
              className="t-subheadline shrink-0 rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-2 py-1.5 outline-none focus:border-[var(--tint)]"
            >
              <option value="default">Default</option>
              <option value="title">Title</option>
              <option value="artist">Artist</option>
              <option value="album">Album</option>
              <option value="year">Year</option>
              <option value="duration">Time</option>
            </select>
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
          <div className="t-caption-2 flex shrink-0 items-center gap-2.5 border-b border-[var(--sep)] px-4 py-1.5 uppercase sm:gap-3 sm:px-6 tracking-[var(--tracking-caption)] text-label-3">
            <span className="w-6 shrink-0 text-right">#</span>
            <span className="w-10 shrink-0" />
            <span className="min-w-0 flex-1">Song</span>
            <span className="hidden w-40 shrink-0 truncate lg:block">Album</span>
            <span className="w-12 shrink-0 text-right">Time</span>
            <span className="w-6 shrink-0" />
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin">
            {/*
              The bottom dock floats over the list, so the last rows need more
              clearance than the dock's own height: 70px dock + 16px breathing
              room + the home indicator. Without this the final tracks cannot be
              scrolled into view.
            */}
            <ul
              role="list"
              style={{ paddingBottom: 'calc(112px + env(safe-area-inset-bottom))' }}
            >
              {visible.map((song, index) => {
                const active = song.id === currentId;
                return (
                  <li key={song.id} className="group relative">
                    <div
                      className={`flex items-center gap-2.5 px-4 py-1.5 transition-colors duration-[var(--dur-fast)] sm:gap-3 sm:px-6 sm:py-[6px] ${
                        active ? 'bg-[color-mix(in_srgb,var(--tint)_16%,transparent)]' : 'hover:bg-label-4'
                      }`}
                    >
                      {/*
                        The number column is decorative: the whole row is the play
                        target, so hover-only affordances never become the only way
                        to start a track (keyboard and touch have no hover).
                      */}
                      <span aria-hidden className="t-caption tabular w-6 shrink-0 text-right text-label-3">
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

                      <span className="t-caption hidden w-40 shrink-0 truncate text-label-3 lg:block">
                        {song.album !== 'Unknown Album' ? song.album : '—'}
                      </span>

                      <span className="t-caption tabular w-12 shrink-0 text-right text-label-3">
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
                          ⋯
                        </button>
                      </div>
                    </div>

                    {menuFor === song.id && (
                      <div
                        role="menu"
                        className="oto-glass absolute right-6 top-full z-20 w-40 overflow-hidden rounded-[var(--r-md)] py-1"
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
