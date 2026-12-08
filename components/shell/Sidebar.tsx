'use client';

import { useMemo } from 'react';
import type { Song } from '../types';

export type LibraryView = 'songs' | 'albums' | 'artists' | 'recent';

interface SidebarProps {
  songs: Song[];
  view: LibraryView;
  playlist: string | null;
  onView: (view: LibraryView) => void;
  onPlaylist: (name: string | null) => void;
  playlists: string[];
  onOpenDownload: () => void;
  downloadActive: boolean;
}

const VIEWS: Array<{ id: LibraryView; label: string; icon: string }> = [
  { id: 'recent', label: 'Recently Added', icon: '◷' },
  { id: 'artists', label: 'Artists', icon: '♫' },
  { id: 'albums', label: 'Albums', icon: '▤' },
  { id: 'songs', label: 'Songs', icon: '♪' },
];

/** Apple Music sidebar: fixed 232px rail, grouped sections, dense 28px rows. */
export default function Sidebar({
  songs,
  view,
  playlist,
  onView,
  onPlaylist,
  playlists,
  onOpenDownload,
  downloadActive,
}: SidebarProps) {
  const counts = useMemo(() => {
    const albums = new Set(songs.map((s) => s.album || 'Unknown Album'));
    const artists = new Set(songs.map((s) => s.artist || 'Unknown Artist'));
    return { songs: songs.length, albums: albums.size, artists: artists.size };
  }, [songs]);

  return (
    <aside
      className="hidden w-[232px] shrink-0 flex-col overflow-hidden border-r border-[var(--sep)] md:flex"
      style={{ background: 'color-mix(in srgb, var(--bg-base) 88%, black)' }}
      aria-label="Library navigation"
    >
      <div className="flex-1 overflow-y-auto scrollbar-thin px-2 py-3" style={{ paddingTop: 'max(var(--space-3), env(safe-area-inset-top))' }}>
        <Section title="Library">
          {VIEWS.map((item) => {
            const active = !playlist && view === item.id;
            return (
              <Row
                key={item.id}
                active={active}
                icon={item.icon}
                label={item.label}
                badge={counts[item.id as keyof typeof counts]}
                onClick={() => {
                  onPlaylist(null);
                  onView(item.id);
                }}
              />
            );
          })}
        </Section>

        <Section title="Playlists" className="mt-4">
          {playlists.length === 0 ? (
            <p className="t-caption px-2 py-1 text-label-3">No playlists yet</p>
          ) : (
            playlists.map((name) => (
              <Row
                key={name}
                active={playlist === name}
                icon="▦"
                label={name}
                onClick={() => onPlaylist(name)}
              />
            ))
          )}
        </Section>

        <Section title="Tools" className="mt-4">
          <Row icon="↓" label="Add Music" onClick={onOpenDownload} badge={downloadActive ? 1 : undefined} />
        </Section>
      </div>

      <div className="border-t border-[var(--sep)] px-3 py-2">
        <p className="t-caption-2 truncate text-label-3">OTO Music</p>
      </div>
    </aside>
  );
}

function Section({
  title,
  children,
  className = '',
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <h2 className="t-caption-2 mb-1 px-2 font-semibold uppercase tracking-[var(--tracking-caption)] text-label-3">
        {title}
      </h2>
      <ul className="space-y-px" role="list">
        {children}
      </ul>
    </div>
  );
}

function Row({
  icon,
  label,
  badge,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  badge?: number;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={`t-subheadline flex w-full items-center gap-2 rounded-[var(--r-sm)] px-2 py-[5px] text-left transition-colors duration-[var(--dur-fast)] ${
          active
            ? 'bg-[color-mix(in_srgb,var(--tint)_22%,transparent)] text-label'
            : 'text-label-2 hover:bg-label-4 hover:text-label'
        }`}
      >
        <span aria-hidden className={`w-4 shrink-0 text-center ${active ? 'text-accent-text' : 'text-label-3'}`}>
          {icon}
        </span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {badge ? <span className="t-caption tabular shrink-0 text-label-3">{badge}</span> : null}
      </button>
    </li>
  );
}
