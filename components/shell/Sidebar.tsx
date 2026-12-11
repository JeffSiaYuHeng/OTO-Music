"use client";

import { memo, useMemo, useState } from "react";
import { useLanguage } from "@/lib/i18n";
import type { Song } from "../types";

export type LibraryView =
  | "home"
  | "search"
  | "library"
  | "songs"
  | "albums"
  | "artists"
  | "recent"
  | "download"
  | "account";

interface SidebarProps {
  songs: Song[];
  view: LibraryView;
  playlist: string | null;
  onView: (view: LibraryView) => void;
  onPlaylist: (name: string | null) => void;
  playlists: string[];
  favoriteCount: number;
  onCreatePlaylist: (name: string) => void;
  onOpenDownload: () => void;
  downloadActive: boolean;
}

function NavIcon({ id, active }: { id: LibraryView | "playlist" | "add"; active?: boolean }) {
  const cls = `size-[17px] shrink-0 transition-colors ${active ? "text-[var(--tint)]" : "text-[var(--tint-text)]/85"}`;
  if (id === "home") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
      </svg>
    );
  }
  if (id === "search") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="7" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
    );
  }
  if (id === "account") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="3.6" />
        <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
      </svg>
    );
  }
  if (id === "recent") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15.5 14" />
      </svg>
    );
  }
  if (id === "artists") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2.5a3 3 0 0 0-3 3v4a3 3 0 0 0 6 0v-4a3 3 0 0 0-3-3z" />
        <path d="M18.5 10.5v1a6.5 6.5 0 0 1-13 0v-1" />
        <line x1="12" y1="18" x2="12" y2="21.5" />
      </svg>
    );
  }
  if (id === "albums") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
        <circle cx="12" cy="12" r="3.2" />
      </svg>
    );
  }
  if (id === "songs") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 17.5V5.5l11-2v12" />
        <circle cx="6.5" cy="17.5" r="2.5" />
        <circle cx="17.5" cy="15.5" r="2.5" />
      </svg>
    );
  }
  if (id === "add") {
    return (
      <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <line x1="12" y1="8.2" x2="12" y2="15.8" />
        <line x1="8.2" y1="12" x2="15.8" y2="12" />
      </svg>
    );
  }
  return (
    <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <line x1="8.5" y1="6.5" x2="20" y2="6.5" />
      <line x1="8.5" y1="12" x2="20" y2="12" />
      <line x1="8.5" y1="17.5" x2="20" y2="17.5" />
      <circle cx="4.5" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="17.5" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

const LIBRARY_VIEWS: Array<{ id: LibraryView; label: string }> = [
  { id: "recent", label: "Recently Added" },
  { id: "artists", label: "Artists" },
  { id: "albums", label: "Albums" },
  { id: "songs", label: "Songs" },
];

function Sidebar({
  songs,
  view,
  playlist,
  onView,
  onPlaylist,
  playlists,
  favoriteCount,
  onCreatePlaylist,
  onOpenDownload,
  downloadActive,
}: SidebarProps) {
  const { t } = useLanguage();
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const counts = useMemo(() => {
    const albums = new Set(songs.map((s) => s.album || "Unknown Album"));
    const artists = new Set(songs.map((s) => s.artist || "Unknown Artist"));
    return { songs: songs.length, albums: albums.size, artists: artists.size };
  }, [songs]);

  function submitNewPlaylist(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewName("");
    setCreating(false);
  }

  return (
    <aside
      className="hidden h-full w-[232px] shrink-0 flex-col overflow-hidden border-r border-[var(--sep)] md:flex"
      style={{ background: "#141416" }}
      aria-label="Library navigation"
    >
      <div
        className="flex-1 overflow-y-auto scrollbar-thin px-3 py-3"
        style={{ paddingTop: "max(var(--space-4), env(safe-area-inset-top))" }}
      >
        <ul className="space-y-0.5" role="list">
          <Row
            active={!playlist && view === "home"}
            icon={<NavIcon id="home" active={!playlist && view === "home"} />}
            label={t("nav.home")}
            onClick={() => {
              onPlaylist(null);
              onView("home");
            }}
          />
          <Row
            active={!playlist && view === "search"}
            icon={<NavIcon id="search" active={!playlist && view === "search"} />}
            label={t("nav.search")}
            onClick={() => {
              onPlaylist(null);
              onView("search");
            }}
          />
        </ul>

        <Section title={t("nav.library")} className="mt-5">
          <Row
            active={playlist === "Favourite Songs"}
            icon={
              <svg
                className={`size-[17px] shrink-0 transition-colors ${
                  playlist === "Favourite Songs" ? "text-[var(--tint)]" : "text-[var(--tint-text)]/85"
                }`}
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden
              >
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            }
            label={t("nav.favorites")}
            badge={favoriteCount}
            onClick={() => onPlaylist("Favourite Songs")}
          />
          {[
            { id: "recent" as const, label: t("nav.recent") },
            { id: "artists" as const, label: t("nav.artists") },
            { id: "albums" as const, label: t("nav.albums") },
            { id: "songs" as const, label: t("nav.songs") },
          ].map((item) => {
            const active = !playlist && view === item.id;
            return (
              <Row
                key={item.id}
                active={active}
                icon={<NavIcon id={item.id} active={active} />}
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

        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between px-2.5">
            <h2 className="t-caption-2 font-semibold tracking-[var(--tracking-caption)] text-label-3">
              {t("nav.playlists")}
            </h2>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              aria-label="New playlist"
              title="New Playlist"
              className={`press grid size-6 place-items-center rounded-md transition-colors ${
                creating
                  ? "bg-white/12 text-label"
                  : "text-label-3 hover:bg-white/10 hover:text-label"
              }`}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </div>

          {creating && (
            <form onSubmit={submitNewPlaylist} className="mb-2 px-1">
              <div className="flex items-center gap-1 rounded-[10px] border border-white/16 bg-surface px-2 py-1 focus-within:border-white/35">
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setCreating(false);
                      setNewName("");
                    }
                  }}
                  placeholder={t("nav.playlistName")}
                  style={{ outline: "none" }}
                  className="t-caption min-w-0 flex-1 bg-transparent py-0.5 text-label placeholder:text-label-3"
                />
                <button
                  type="submit"
                  disabled={!newName.trim()}
                  aria-label="Create"
                  className="press grid size-6 shrink-0 place-items-center rounded-md bg-[var(--tint)] text-white disabled:opacity-35"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </button>
              </div>
            </form>
          )}

          <ul className="space-y-0.5" role="list">
            {playlists.length === 0 && !creating ? (
              <li>
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="flex w-full items-center gap-2 rounded-[var(--r-sm)] px-2.5 py-1.5 text-left text-xs text-label-3 transition-colors hover:bg-white/5 hover:text-label-2"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  <span>{t("nav.newPlaylist")}</span>
                </button>
              </li>
            ) : (
              playlists.map((name) => (
                <Row
                  key={name}
                  active={playlist === name}
                  icon={<NavIcon id="playlist" active={playlist === name} />}
                  label={name}
                  onClick={() => onPlaylist(name)}
                />
              ))
            )}
          </ul>
        </div>

        <Section title={t("nav.tools")} className="mt-5">
          <Row
            active={!playlist && view === "download"}
            icon={<NavIcon id="add" active={!playlist && view === "download"} />}
            label={t("nav.addMusic")}
            onClick={onOpenDownload}
            badge={downloadActive ? 1 : undefined}
          />
          <Row
            active={!playlist && view === "account"}
            icon={<NavIcon id="account" active={!playlist && view === "account"} />}
            label={t("nav.account")}
            onClick={() => onView("account")}
          />
        </Section>
      </div>

      <div className="flex items-center gap-2.5 border-t border-[var(--sep)] px-3.5 py-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icon.svg" alt="" className="size-7 shrink-0 rounded-[7px] shadow-sm" />
        <div className="min-w-0">
          <p className="t-caption truncate font-semibold leading-tight text-label">OTO Music</p>
          <p className="t-caption-2 truncate leading-tight text-label-3">{songs.length} tracks</p>
        </div>
      </div>
    </aside>
  );
}

function Section({
  title,
  children,
  className = "",
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <h2 className="t-caption-2 mb-1.5 px-2.5 font-semibold tracking-[var(--tracking-caption)] text-label-3">
        {title}
      </h2>
      <ul className="space-y-0.5" role="list">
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
  icon: React.ReactNode;
  label: string;
  badge?: number;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        onClick={onClick}
        aria-current={active ? "page" : undefined}
        className={`flex w-full items-center gap-2.5 rounded-[var(--r-sm)] px-2.5 py-[7px] text-left text-[13.5px] leading-none transition-colors duration-[var(--dur-fast)] ${
          active
            ? "bg-white/10 font-semibold text-label"
            : "font-medium text-label-2 hover:bg-white/5 hover:text-label"
        }`}
      >
        <span className="grid w-[18px] shrink-0 place-items-center">{icon}</span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {badge ? <span className="t-caption-2 tabular shrink-0 text-label-3">{badge}</span> : null}
      </button>
    </li>
  );
}

export default memo(Sidebar);
