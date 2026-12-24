"use client";

import { memo, useMemo, useState } from "react";
import { thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { usePwaInstall } from "@/lib/pwa-install";
import { useOffline } from "@/lib/offline";
import type { Song } from "../types";
import type { LibraryView } from "./Sidebar";

interface MobileLibraryHubProps {
  songs: Song[];
  playlists: string[];
  favoriteCount?: number;
  currentId?: string;
  playing: boolean;
  onSelectView: (view: LibraryView) => void;
  onSelectPlaylist: (name: string) => void;
  onCreatePlaylist: (name: string) => void;
  onPlay: (song: Song) => void;
}

function MobileLibraryHub({
  songs,
  playlists,
  favoriteCount = 0,
  currentId,
  playing,
  onSelectView,
  onSelectPlaylist,
  onCreatePlaylist,
  onPlay,
}: MobileLibraryHubProps) {
  const { t } = useLanguage();
  const { isStandalone, installed, triggerInstall } = usePwaInstall();
  const { cachedIds, autoCacheEnabled } = useOffline();
  const showInstallBtn = !isStandalone && !installed;
  const [showPlaylists, setShowPlaylists] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const recentSongs = useMemo(
    () => [...songs].sort((a, b) => b.addedAt - a.addedAt).slice(0, 12),
    [songs],
  );

  const rows: Array<{ id: LibraryView; label: string; icon: React.ReactNode }> = [
    {
      id: "artists",
      label: t("nav.artists"),
      icon: (
        <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2.5a3 3 0 0 0-3 3v4a3 3 0 0 0 6 0v-4a3 3 0 0 0-3-3z" />
          <path d="M18.5 10.5v1a6.5 6.5 0 0 1-13 0v-1" />
          <line x1="12" y1="18" x2="12" y2="21.5" />
        </svg>
      ),
    },
    {
      id: "albums",
      label: t("nav.albums"),
      icon: (
        <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
          <circle cx="12" cy="12" r="3.2" />
        </svg>
      ),
    },
    {
      id: "songs",
      label: t("nav.songs"),
      icon: (
        <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 17.5V5.5l11-2v12" />
          <circle cx="6.5" cy="17.5" r="2.5" />
          <circle cx="17.5" cy="15.5" r="2.5" />
        </svg>
      ),
    },
    {
      id: "download",
      label: t("nav.addDownloaded"),
      icon: (
        <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8m-3.5-3.5L12 16l3.5-3.5" />
        </svg>
      ),
    },
    {
      // The account page must be reachable on a phone; the sidebar that hosts
      // it on desktop is hidden below md.
      id: "account",
      label: t("nav.account"),
      icon: (
        <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="3.6" />
          <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
        </svg>
      ),
    },
  ];

  return (
    <section className="view-enter flex min-w-0 flex-1 flex-col overflow-hidden md:hidden" aria-label="Library">
      <div
        className="flex-1 overflow-y-auto px-5 pb-36"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + var(--space-5))" }}
      >
        <div className="flex items-center justify-between">
          <h1 className="text-[30px] font-bold tracking-tight text-label">{t("nav.library")}</h1>
          <button
            type="button"
            onClick={() => {
              setShowPlaylists(true);
              setCreating((v) => !v);
            }}
            aria-label="New playlist"
            className="press inline-flex h-9 items-center gap-1.5 rounded-full border border-white/14 bg-surface px-3.5 text-xs font-semibold text-label"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            <span>Playlist</span>
          </button>
        </div>

        {/* Apple Music Grouped Library Rows */}
        <div className="mt-4 divide-y divide-[var(--sep)] border-y border-[var(--sep)]">
          <button
            type="button"
            onClick={() => onSelectPlaylist("Favourite Songs")}
            className="press flex w-full items-center gap-3.5 py-3 text-left"
          >
            <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            <span className="flex-1 text-[16px] font-medium text-label">{t("nav.favorites")}</span>
            <span className="text-xs text-label-3">{favoriteCount}</span>
            <svg className="size-4 text-label-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          {(autoCacheEnabled || cachedIds.size > 0) && (
            <button
              type="button"
              onClick={() => onSelectView("offline")}
              className="press flex w-full items-center gap-3.5 py-3 text-left"
            >
              <svg className="size-5 text-[var(--success)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7.5v7" />
                <polyline points="9 12 12 15 15 12" />
              </svg>
              <span className="flex-1 text-[16px] font-medium text-label">{t("offline.navLabel")}</span>
              <span className="text-xs text-label-3">{cachedIds.size}</span>
              <svg className="size-4 text-label-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowPlaylists((v) => !v)}
            className="flex w-full items-center gap-3.5 py-3 text-left"
          >
            <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
              <line x1="8.5" y1="6.5" x2="20" y2="6.5" />
              <line x1="8.5" y1="12" x2="20" y2="12" />
              <line x1="8.5" y1="17.5" x2="20" y2="17.5" />
              <circle cx="4.5" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
              <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
              <circle cx="4.5" cy="17.5" r="1.1" fill="currentColor" stroke="none" />
            </svg>
            <span className="flex-1 text-[16px] font-medium text-label">{t("nav.playlists")}</span>
            <span className="text-xs text-label-3">{playlists.length}</span>
            <svg
              className={`size-4 text-label-3 transition-transform ${showPlaylists ? "rotate-90" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          {showPlaylists && (
            <div className="space-y-2 bg-white/[0.03] px-2 py-2.5">
              {creating && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = newName.trim();
                    if (!trimmed) return;
                    onCreatePlaylist(trimmed);
                    setNewName("");
                    setCreating(false);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Playlist name…"
                    className="t-subheadline h-9 flex-1 rounded-xl border border-white/15 bg-surface px-3 text-label outline-none placeholder:text-label-3"
                  />
                  <button
                    type="submit"
                    disabled={!newName.trim()}
                    className="press h-9 rounded-xl bg-[var(--tint)] px-3.5 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Create
                  </button>
                </form>
              )}
              {playlists.length === 0 ? (
                <p className="px-2 py-1 text-xs text-label-3">No playlists yet. Tap + Playlist above.</p>
              ) : (
                playlists.map((name) => (
                  <button
                    key={name}
                    onClick={() => onSelectPlaylist(name)}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-sm font-medium text-label-2 hover:bg-white/8"
                  >
                    <span>{name}</span>
                    <span className="text-xs text-label-3">›</span>
                  </button>
                ))
              )}
            </div>
          )}

          {rows.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onSelectView(r.id)}
              className="flex w-full items-center gap-3.5 py-3 text-left"
            >
              {r.icon}
              <span className="flex-1 text-[16px] font-medium text-label">{r.label}</span>
              <svg className="size-4 text-label-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          ))}

          {showInstallBtn && (
            <button
              type="button"
              onClick={() => void triggerInstall()}
              className="press flex w-full items-center gap-3.5 py-3 text-left"
            >
              <svg className="size-5 text-[var(--tint)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="2.5" width="14" height="19" rx="3" />
                <path d="M12 7v8" />
                <polyline points="8.5 11.5 12 15 15.5 11.5" />
              </svg>
              <span className="flex-1 text-[16px] font-medium text-label">{t("pwa.installBtn")}</span>
              <svg className="size-4 text-label-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          )}
        </div>

        {/* Recently Added 2-Column Grid */}
        <div className="mt-6">
          <h2 className="mb-3 text-[19px] font-bold tracking-tight text-label">{t("home.recentlyAdded")}</h2>
          <div className="grid grid-cols-2 gap-3.5">
            {recentSongs.map((song) => {
              const isCurrent = song.id === currentId;
              return (
                <button
                  key={song.id}
                  onClick={() => onPlay(song)}
                  className="press group text-left"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                    {song.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumbUrl(song.coverUrl, 320)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-3xl text-label-3">♪</div>
                    )}
                    {isCurrent && playing && (
                      <span className="absolute bottom-2 right-2 grid size-7 place-items-center rounded-full bg-[var(--tint)] text-[10px] text-white shadow">
                        ❚❚
                      </span>
                    )}
                  </div>
                  <p className={`mt-1.5 truncate text-[13px] font-medium ${isCurrent ? "text-[var(--tint-text)]" : "text-label"}`}>
                    {song.title}
                  </p>
                  <p className="truncate text-[12px] text-label-3">{song.artist}</p>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

export default memo(MobileLibraryHub);
