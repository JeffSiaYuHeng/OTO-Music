"use client";

import { memo, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  ClockCounterClockwise,
  CloudArrowDown,
  Disc,
  DownloadSimple,
  GearSix,
  House,
  MagnifyingGlass,
  MicrophoneStage,
  MusicNotes,
  Playlist,
  PlusCircle,
} from "@phosphor-icons/react";
import { useLanguage } from "@/lib/i18n";
import { usePwaInstall } from "@/lib/pwa-install";
import { useOffline } from "@/lib/offline";
import type { Song } from "../types";

export type LibraryView =
  | "home"
  | "search"
  | "library"
  | "offline"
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
  onOpenGuide?: () => void;
}

const SIDEBAR_STORAGE_KEY = "oto.sidebarCollapsed";

function NavIcon({ id, active }: { id: LibraryView | "playlist" | "add" | "install"; active?: boolean }) {
  const cls = `size-[18px] shrink-0 transition-colors ${active ? "text-[var(--tint)]" : "text-[var(--tint-text)]/85"}`;
  const weight = active ? "fill" : "light";
  switch (id) {
    case "install":
      return <DownloadSimple weight={weight} className={cls} aria-hidden />;
    case "home":
      return <House weight={weight} className={cls} aria-hidden />;
    case "search":
      return <MagnifyingGlass weight={weight} className={cls} aria-hidden />;
    case "account":
      return <GearSix weight={weight} className={cls} aria-hidden />;
    case "offline":
      return <CloudArrowDown weight={weight} className={cls} aria-hidden />;
    case "recent":
      return <ClockCounterClockwise weight={weight} className={cls} aria-hidden />;
    case "artists":
      return <MicrophoneStage weight={weight} className={cls} aria-hidden />;
    case "albums":
      return <Disc weight={weight} className={cls} aria-hidden />;
    case "songs":
      return <MusicNotes weight={weight} className={cls} aria-hidden />;
    case "add":
      return <PlusCircle weight={weight} className={cls} aria-hidden />;
    default:
      return <Playlist weight={weight} className={cls} aria-hidden />;
  }
}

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
  onOpenGuide,
}: SidebarProps) {
  const { t } = useLanguage();
  const { isStandalone, installed, triggerInstall } = usePwaInstall();
  const { cachedIds, autoCacheEnabled } = useOffline();
  const showInstallBtn = !isStandalone && !installed;
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [collapsed, setCollapsed] = useState(false);

  const openGuide = () => {
    if (onOpenGuide) onOpenGuide();
    else window.dispatchEvent(new CustomEvent("oto:open-guide"));
  };

  useEffect(() => {
    try {
      if (window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1") {
        setCollapsed(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (next) setCreating(false);
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    const onToggle = () => toggleCollapsed();
    window.addEventListener("oto:toggle-sidebar", onToggle);
    return () => window.removeEventListener("oto:toggle-sidebar", onToggle);
  }, []);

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
      className={`hidden h-full shrink-0 flex-col overflow-hidden border-r border-[var(--sep)] transition-[width] duration-[260ms] ease-[cubic-bezier(0.32,0.72,0,1)] md:flex ${
        collapsed ? "w-[68px]" : "w-[232px]"
      }`}
      style={{ background: "#141416" }}
      aria-label="Library navigation"
    >
      {/* Top brand + collapse toggle */}
      <div
        className={`flex shrink-0 items-center border-b border-white/[0.06] py-2.5 ${
          collapsed ? "justify-center px-2" : "justify-between px-3.5"
        }`}
        style={{ paddingTop: "max(10px, env(safe-area-inset-top))" }}
      >
        {!collapsed && (
          <div className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.svg" alt="" className="size-6 shrink-0 rounded-[6px] shadow-sm" />
            <span className="truncate text-[13.5px] font-bold tracking-tight text-label">OTO Music</span>
          </div>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
          title={collapsed ? t("nav.expandSidebar") : t("nav.collapseSidebar")}
          className="press grid size-7 shrink-0 place-items-center rounded-lg text-label-3 transition-colors hover:bg-white/10 hover:text-label"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <line x1="9" y1="4" x2="9" y2="20" />
          </svg>
        </button>
      </div>

      <div
        className={`flex-1 overflow-y-auto scrollbar-thin py-3 ${
          collapsed ? "px-2" : "px-3"
        }`}
      >
        <ul className="space-y-0.5" role="list">
          <Row
            collapsed={collapsed}
            active={!playlist && view === "home"}
            icon={<NavIcon id="home" active={!playlist && view === "home"} />}
            label={t("nav.home")}
            onClick={() => {
              onPlaylist(null);
              onView("home");
            }}
          />
          <Row
            collapsed={collapsed}
            tourId="sidebar-search"
            active={!playlist && view === "search"}
            icon={<NavIcon id="search" active={!playlist && view === "search"} />}
            label={t("nav.search")}
            onClick={() => {
              onPlaylist(null);
              onView("search");
            }}
          />
        </ul>

        <Section title={t("nav.library")} collapsed={collapsed} className="mt-4" tourId="sidebar-library">
          <Row
            collapsed={collapsed}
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
          {(autoCacheEnabled || cachedIds.size > 0) && (
            <Row
              collapsed={collapsed}
              active={!playlist && view === "offline"}
              icon={<NavIcon id="offline" active={!playlist && view === "offline"} />}
              label={t("offline.navLabel")}
              badge={cachedIds.size}
              onClick={() => {
                onPlaylist(null);
                onView("offline");
              }}
            />
          )}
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
                collapsed={collapsed}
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

        <div className="mt-4">
          {collapsed ? (
            <div className="my-2 border-t border-white/[0.08]" />
          ) : (
            <div className="mb-1.5 flex items-center justify-between px-2.5">
              <h2 className="t-caption-2 font-semibold tracking-[var(--tracking-caption)] text-label-3">
                {t("nav.playlists")}
              </h2>
              <button
                type="button"
                onClick={() => setCreating((v) => !v)}
                aria-label={t("nav.newPlaylist")}
                title={t("nav.newPlaylist")}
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
          )}

          {!collapsed && creating && (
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
                  aria-label={t("nav.create")}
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
                  title={t("nav.newPlaylist")}
                  onClick={() => {
                    if (collapsed) setCollapsed(false);
                    setCreating(true);
                  }}
                  className={`flex w-full items-center rounded-[var(--r-sm)] py-1.5 text-xs text-label-3 transition-colors hover:bg-white/5 hover:text-label-2 ${
                    collapsed ? "justify-center px-0" : "gap-2 px-2.5 text-left"
                  }`}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  {!collapsed && <span>{t("nav.newPlaylist")}</span>}
                </button>
              </li>
            ) : (
              playlists.map((name) => (
                <Row
                  key={name}
                  collapsed={collapsed}
                  active={playlist === name}
                  icon={<NavIcon id="playlist" active={playlist === name} />}
                  label={name}
                  onClick={() => onPlaylist(name)}
                />
              ))
            )}
          </ul>
        </div>

        <Section title={t("nav.tools")} collapsed={collapsed} className="mt-4">
          <Row
            collapsed={collapsed}
            tourId="sidebar-add"
            active={!playlist && view === "download"}
            icon={<NavIcon id="add" active={!playlist && view === "download"} />}
            label={t("nav.addMusic")}
            onClick={onOpenDownload}
            badge={downloadActive ? 1 : undefined}
            highlightBadge={downloadActive}
          />
          {showInstallBtn && (
            <Row
              collapsed={collapsed}
              active={false}
              icon={<NavIcon id="install" active={false} />}
              label={t("pwa.installBtn")}
              onClick={() => void triggerInstall()}
            />
          )}
          <Row
            collapsed={collapsed}
            tourId="sidebar-account"
            active={!playlist && view === "account"}
            icon={<NavIcon id="account" active={!playlist && view === "account"} />}
            label={t("nav.account")}
            onClick={() => onView("account")}
          />
        </Section>
      </div>

      <div
        className={`flex items-center border-t border-[var(--sep)] py-2.5 ${
          collapsed ? "flex-col justify-center gap-2 px-2" : "justify-between gap-2 px-3.5"
        }`}
      >
        {collapsed ? (
          <>
            <button
              type="button"
              onClick={openGuide}
              aria-label={t("nav.guide")}
              title={t("nav.guide")}
              className="press grid size-7 place-items-center rounded-lg text-label-3 transition-colors hover:bg-white/10 hover:text-label"
            >
              <BookOpen weight="light" className="size-4" aria-hidden />
            </button>
            <span
              title={`OTO Music · ${t("nav.tracksCount", { count: songs.length })}`}
              className="t-caption-2 tabular font-semibold text-label-3"
            >
              {songs.length}
            </span>
          </>
        ) : (
          <>
            <p className="t-caption-2 tabular truncate leading-tight text-label-3">
              {t("nav.tracksCount", { count: songs.length })}
            </p>
            <button
              type="button"
              onClick={openGuide}
              aria-label={t("nav.guide")}
              title={t("nav.guide")}
              className="press inline-flex shrink-0 items-center gap-1 rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-label-2 transition-colors hover:border-white/[0.16] hover:bg-white/[0.09] hover:text-label"
            >
              <BookOpen weight="light" className="size-3.5 text-[var(--tint-text)]" aria-hidden />
              <span>{t("nav.guide")}</span>
            </button>
          </>
        )}
      </div>
    </aside>
  );
}

function Section({
  title,
  collapsed,
  children,
  className = "",
  tourId,
}: {
  title: string;
  collapsed?: boolean;
  children: React.ReactNode;
  className?: string;
  tourId?: string;
}) {
  return (
    <div className={className} data-tour={tourId}>
      {collapsed ? (
        <div className="my-2 border-t border-white/[0.08]" />
      ) : (
        <h2 className="t-caption-2 mb-1.5 px-2.5 font-semibold tracking-[var(--tracking-caption)] text-label-3">
          {title}
        </h2>
      )}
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
  highlightBadge,
  collapsed,
  active,
  tourId,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  badge?: number;
  highlightBadge?: boolean;
  collapsed?: boolean;
  active?: boolean;
  tourId?: string;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        data-tour={tourId}
        onClick={onClick}
        title={collapsed ? label : undefined}
        aria-label={collapsed ? label : undefined}
        aria-current={active ? "page" : undefined}
        className={`relative flex w-full items-center rounded-[var(--r-sm)] text-[13.5px] leading-none transition-colors duration-[var(--dur-fast)] ${
          collapsed ? "justify-center px-0 py-2.5" : "gap-2.5 px-2.5 py-[7px] text-left"
        } ${
          active
            ? "bg-white/10 font-semibold text-label"
            : "font-medium text-label-2 hover:bg-white/5 hover:text-label"
        }`}
      >
        <span className="relative grid w-[18px] shrink-0 place-items-center">
          {icon}
          {collapsed && highlightBadge && (
            <span className="absolute -right-1 -top-1 size-2 animate-pulse rounded-full bg-[var(--tint)]" />
          )}
        </span>
        {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
        {!collapsed && badge ? (
          <span
            className={`t-caption-2 tabular shrink-0 ${
              highlightBadge
                ? "rounded-full bg-[var(--tint)] px-1.5 py-0.5 font-bold text-white"
                : "text-label-3"
            }`}
          >
            {badge}
          </span>
        ) : null}
      </button>
    </li>
  );
}

export default memo(Sidebar);
