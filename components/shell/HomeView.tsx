"use client";

import { memo, useMemo, useRef } from "react";
import { thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { useOffline } from "@/lib/offline";
import { usePwaInstall } from "@/lib/pwa-install";
import { groupByAlbum, groupByArtist, type Group } from "@/src/library/collections";
import type { Song } from "../types";
import type { LibraryView } from "./Sidebar";
import TiltCover from "./TiltCover";

const FAV_PLAYLIST = "Favourite Songs";

interface HomeViewProps {
  songs: Song[];
  playlistMap: Record<string, string[]>;
  favoriteIds: Set<string>;
  recentlyPlayedIds: string[];
  currentId?: string;
  playing: boolean;
  onPlay: (song: Song, context?: Song[]) => void;
  onPlayAlbum: (albumSongs: Song[]) => void;
  onShuffleAll: () => void;
  onNavigate: (view: LibraryView) => void;
  onSelectPlaylist: (name: string) => void;
  onOpenGroup: (group: Group) => void;
}

function ChevronRight({ className = "size-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

function ChevronLeft({ className = "size-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function Shelf({
  title,
  onSeeAll,
  children,
}: {
  title: string;
  onSeeAll?: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  return (
    <div className="mt-8 w-full min-w-0 first:mt-6">
      {onSeeAll ? (
        <button
          type="button"
          onClick={onSeeAll}
          aria-label={`See all ${title}`}
          className="group -mx-1 mb-2 inline-flex min-h-[44px] items-center gap-1 px-1 text-left"
        >
          <h2 className="t-headline text-label group-hover:underline">{title}</h2>
          <ChevronRight className="size-4 text-label-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-label" />
        </button>
      ) : (
        <h2 className="t-headline mb-3.5 text-label">{title}</h2>
      )}
      <div className="group/shelf relative w-full min-w-0 overflow-hidden">
        <div
          ref={ref}
          className="cascade no-scrollbar flex w-full gap-4 overflow-x-auto overscroll-x-contain pb-2"
          style={{ scrollSnapType: "x proximity" }}
        >
          {children}
        </div>
        <button
          type="button"
          aria-label={`Scroll ${title} left`}
          onClick={() => ref.current?.scrollBy({ left: -520, behavior: "smooth" })}
          className="press hidden sm:grid absolute left-2 top-1/2 z-10 size-9 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/60 text-white opacity-0 backdrop-blur-md transition-opacity duration-200 hover:bg-black/80 group-hover/shelf:opacity-100"
        >
          <ChevronLeft />
        </button>
        <button
          type="button"
          aria-label={`Scroll ${title} right`}
          onClick={() => ref.current?.scrollBy({ left: 520, behavior: "smooth" })}
          className="press hidden sm:grid absolute right-2 top-1/2 z-10 size-9 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/60 text-white opacity-0 backdrop-blur-md transition-opacity duration-200 hover:bg-black/80 group-hover/shelf:opacity-100"
        >
          <ChevronRight />
        </button>
      </div>
    </div>
  );
}

function PlaylistCollage({ covers }: { covers: string[] }) {
  if (covers.length === 0) {
    return (
      <div className="grid size-full place-items-center bg-gradient-to-br from-white/12 to-white/[0.04] text-base text-white/55">
        ♪
      </div>
    );
  }
  if (covers.length < 4) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={thumbUrl(covers[0], 160)}
        alt=""
        loading="lazy"
        decoding="async"
        className="size-full object-cover"
      />
    );
  }
  return (
    <div className="grid size-full grid-cols-2 grid-rows-2">
      {covers.slice(0, 4).map((url, idx) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`${url}-${idx}`}
          src={thumbUrl(url, 160)}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
        />
      ))}
    </div>
  );
}

function HomeView({
  songs,
  playlistMap,
  favoriteIds,
  recentlyPlayedIds,
  currentId,
  playing,
  onPlay,
  onPlayAlbum,
  onShuffleAll,
  onNavigate,
  onSelectPlaylist,
  onOpenGroup,
}: HomeViewProps) {
  const { t } = useLanguage();
  const { isStandalone, installed, triggerInstall } = usePwaInstall();
  const { cachedIds, autoCacheEnabled } = useOffline();
  const showInstallBtn = !isStandalone && !installed;

  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return t("home.goodMorning");
    if (hour < 18) return t("home.goodAfternoon");
    return t("home.goodEvening");
  }, [t]);

  const songById = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);

  const recentlyPlayed = useMemo(() => {
    const list: Song[] = [];
    for (const id of recentlyPlayedIds) {
      const s = songById.get(id);
      if (s) list.push(s);
      if (list.length >= 16) break;
    }
    return list;
  }, [recentlyPlayedIds, songById]);

  const recentSongs = useMemo(
    () => [...songs].sort((a, b) => b.addedAt - a.addedAt).slice(0, 16),
    [songs],
  );

  const albumGroups = useMemo(() => {
    const all = groupByAlbum(songs);
    return all.filter((g) => Boolean(g.coverUrl)).slice(0, 16);
  }, [songs]);

  const artistGroups = useMemo(() => {
    const all = groupByArtist(songs);
    return all
      .filter((g) => g.name && g.name !== "Unknown Artist")
      .sort((a, b) => {
        const aFav = a.songs.filter((s) => favoriteIds.has(s.id)).length;
        const bFav = b.songs.filter((s) => favoriteIds.has(s.id)).length;
        return bFav - aFav || b.songs.length - a.songs.length;
      })
      .slice(0, 14);
  }, [songs, favoriteIds]);

  const customPlaylists = useMemo(() => {
    return Object.entries(playlistMap)
      .filter(([name]) => name !== FAV_PLAYLIST)
      .map(([name, ids]) => {
        const tracks = ids.map((id) => songById.get(id)).filter((s): s is Song => Boolean(s));
        const covers: string[] = [];
        for (const tr of tracks) {
          if (tr.coverUrl && !covers.includes(tr.coverUrl)) covers.push(tr.coverUrl);
          if (covers.length >= 4) break;
        }
        return { name, tracks, covers };
      })
      .sort((a, b) => b.tracks.length - a.tracks.length)
      .slice(0, 4);
  }, [playlistMap, songById]);

  const quickTiles = useMemo(() => {
    const tiles: Array<{
      id: string;
      title: string;
      subtitle: string;
      accent: string;
      icon: React.ReactNode;
      onOpen: () => void;
    }> = [
      {
        id: "favorites",
        title: t("nav.favorites"),
        subtitle: t("home.songsCount", { count: favoriteIds.size }),
        accent: "rgba(250, 45, 72, 0.16)",
        icon: (
          <div
            className="grid size-full place-items-center text-white"
            style={{
              background:
                "radial-gradient(circle at 28% 22%, #ff5c7a 0%, #fa2d48 52%, #b91c48 100%)",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.28)",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]">
              <path d="M12 2.4c.42 0 .8.24.98.62l2.44 5.06 5.56.78c.42.06.76.35.89.75.13.4.02.84-.29 1.13l-4.04 3.9.98 5.53c.07.42-.1.84-.44 1.09a1.08 1.08 0 0 1-1.15.08L12 18.7l-4.93 2.64c-.38.2-.83.17-1.15-.08a1.09 1.09 0 0 1-.44-1.09l.98-5.53-4.04-3.9a1.09 1.09 0 0 1-.29-1.13c.13-.4.47-.69.89-.75l5.56-.78 2.44-5.06c.18-.38.56-.62.98-.62Z" />
            </svg>
          </div>
        ),
        onOpen: () => onSelectPlaylist(FAV_PLAYLIST),
      },
      ...(autoCacheEnabled || cachedIds.size > 0
        ? [
            {
              id: "offline",
              title: t("offline.navLabel"),
              subtitle: t("home.songsCount", { count: cachedIds.size }),
              accent: "rgba(20, 184, 166, 0.16)",
              icon: (
                <div
                  className="grid size-full place-items-center text-white"
                  style={{
                    background:
                      "radial-gradient(circle at 28% 22%, #2dd4bf 0%, #0d9488 56%, #0f5f5c 100%)",
                    boxShadow: "inset 0 1px 0 rgba(255,255,255,0.26)",
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]">
                    <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.2" stroke="currentColor" strokeWidth="1.9" />
                    <path d="M12 7.5v7" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
                    <path d="M9 11.8 12 14.8l3-3" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M8.8 17h6.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                  </svg>
                </div>
              ),
              onOpen: () => onNavigate("offline"),
            },
          ]
        : []),
      {
        id: "songs",
        title: t("nav.songs"),
        subtitle: t("home.songsCount", { count: songs.length }),
        accent: "rgba(129, 140, 248, 0.16)",
        icon: (
          <div
            className="grid size-full place-items-center text-white"
            style={{
              background:
                "radial-gradient(circle at 28% 22%, #818cf8 0%, #5b5ce6 55%, #3730a3 100%)",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.26)",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]">
              <path d="M19.5 3.6a1 1 0 0 0-.82-.22l-9 1.64A1 1 0 0 0 8.86 6v9.6a3.35 3.35 0 1 0 1.84 3V9.5l7.46-1.36v5.46a3.35 3.35 0 1 0 1.84 3V4.36a1 1 0 0 0-.5-.76Z" />
            </svg>
          </div>
        ),
        onOpen: () => onNavigate("songs"),
      },
    ];

    for (const pl of customPlaylists) {
      if (tiles.length >= 6) break;
      tiles.push({
        id: `pl-${pl.name}`,
        title: pl.name,
        subtitle: t("home.songsCount", { count: pl.tracks.length }),
        accent: "rgba(255, 255, 255, 0.08)",
        icon: <PlaylistCollage covers={pl.covers} />,
        onOpen: () => onSelectPlaylist(pl.name),
      });
    }

    if (tiles.length < 4) {
      tiles.push({
        id: "recent",
        title: t("nav.recent"),
        subtitle: t("home.songsCount", { count: Math.min(songs.length, 200) }),
        accent: "rgba(245, 158, 11, 0.16)",
        icon: (
          <div
            className="grid size-full place-items-center text-white"
            style={{
              background:
                "radial-gradient(circle at 28% 22%, #fbbf24 0%, #d97706 58%, #9a3412 100%)",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.26)",
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]">
              <circle cx="12" cy="12" r="8.75" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.9" />
              <path d="M12 7.2v5l3.3 2" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        ),
        onOpen: () => onNavigate("recent"),
      });
    }

    return tiles;
  }, [t, favoriteIds.size, cachedIds.size, autoCacheEnabled, songs.length, customPlaylists, onSelectPlaylist, onNavigate]);

  return (
    <section className="view-enter flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Home">
      <div
        className="no-scrollbar md:scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden px-4 pb-36 md:px-9 md:pb-28"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + var(--space-5))" }}
      >
        {/* Header with time-of-day greeting & quick actions */}
        <div className="flex items-end justify-between gap-3">
          <h1 className="t-title-large font-bold tracking-tight text-label">{greeting}</h1>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("oto:open-guide"))}
              aria-label={t("nav.guide")}
              title={t("nav.guide")}
              className="press grid size-8 place-items-center rounded-full border border-white/15 bg-white/[0.08] text-white/85 backdrop-blur-md transition-colors hover:bg-white/[0.15] md:hidden"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="12" r="9.5" />
                <path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.8c0 1.6-2.4 2.1-2.4 3.5" />
                <circle cx="12" cy="17.2" r="0.9" fill="currentColor" stroke="none" />
              </svg>
            </button>
            {showInstallBtn && (
              <button
                type="button"
                onClick={() => void triggerInstall()}
                className="press inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.08] px-3.5 py-1.5 text-xs font-semibold text-white/90 backdrop-blur-md transition-colors hover:bg-white/[0.15]"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 3v12" />
                  <polyline points="7 10 12 15 17 10" />
                  <path d="M5 21h14" />
                </svg>
                <span>{t("pwa.installBtn")}</span>
              </button>
            )}
            {songs.length > 0 && (
              <button
                type="button"
                onClick={onShuffleAll}
                className="press inline-flex items-center gap-1.5 rounded-full bg-[var(--tint)] px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:brightness-110"
              >
                <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <polygon points="6 4 20 12 6 20 6 4" />
                </svg>
                <span>{t("home.shuffle")}</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick-Access Library & Playlists Grid */}
        <div
          className={`mt-5 grid grid-cols-2 gap-2.5 ${
            quickTiles.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"
          }`}
        >
          {quickTiles.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={tile.onOpen}
              style={{ ["--tile-accent" as string]: tile.accent }}
              className="press group relative flex h-[62px] items-center gap-3 overflow-hidden rounded-[14px] border border-white/[0.08] bg-white/[0.045] px-2.5 text-left transition-all duration-200 hover:border-white/[0.15] hover:bg-white/[0.085] active:bg-white/[0.11]"
            >
              {/* Subtle ambient tint glow from the icon */}
              <span
                aria-hidden
                className="pointer-events-none absolute -left-4 top-1/2 size-24 -translate-y-1/2 rounded-full opacity-55 blur-2xl transition-opacity duration-200 group-hover:opacity-90"
                style={{ background: "var(--tile-accent)" }}
              />
              <div className="relative z-10 size-[42px] shrink-0 overflow-hidden rounded-[10px] bg-surface-2 shadow-[0_4px_12px_rgba(0,0,0,0.28)]">
                {tile.icon}
              </div>
              <div className="relative z-10 min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold leading-tight text-label">
                  {tile.title}
                </p>
                <p className="mt-0.5 truncate text-[11.5px] text-label-3">
                  {tile.subtitle}
                </p>
              </div>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
                className="relative z-10 hidden shrink-0 text-white/35 opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100 sm:block"
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          ))}
        </div>

        {/* Recently Played (only shown once the user has real listening history) */}
        {recentlyPlayed.length > 0 && (
          <Shelf title={t("home.recentlyPlayed")}>
            {recentlyPlayed.map((song, idx) => {
              const isCurrent = song.id === currentId;
              return (
                <button
                  key={`played-${song.id}`}
                  type="button"
                  onClick={() => onPlay(song, recentlyPlayed)}
                  style={{ ["--i" as string]: Math.min(idx, 12), scrollSnapAlign: "start" }}
                  className="press group w-[144px] shrink-0 text-left sm:w-[158px]"
                >
                  <TiltCover hoverScale={1} maxTilt={4.5} className="aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                    {song.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrl(song.coverUrl, 160)}
                        alt=""
                        loading={idx < 5 ? "eager" : "lazy"}
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-3xl text-label-3">♪</div>
                    )}
                    <span
                      className={`absolute bottom-2 right-2 grid size-8 place-items-center rounded-full text-xs text-white backdrop-blur-md transition-opacity ${
                        isCurrent && playing ? "bg-[var(--tint)] opacity-100" : "bg-black/60 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      {isCurrent && playing ? "❚❚" : "▶"}
                    </span>
                  </TiltCover>
                  <p className={`mt-2 truncate text-[13px] font-medium ${isCurrent ? "text-[var(--tint-text)]" : "text-label"}`}>
                    {song.title}
                  </p>
                  <p className="truncate text-[12px] text-label-3">{song.artist}</p>
                </button>
              );
            })}
          </Shelf>
        )}

        {/* Recently Added */}
        {recentSongs.length > 0 && (
          <Shelf title={t("home.recentlyAdded")} onSeeAll={() => onNavigate("recent")}>
            {recentSongs.map((song, idx) => {
              const isCurrent = song.id === currentId;
              return (
                <button
                  key={song.id}
                  type="button"
                  onClick={() => onPlay(song, recentSongs)}
                  style={{ ["--i" as string]: Math.min(idx, 12), scrollSnapAlign: "start" }}
                  className="press group w-[144px] shrink-0 text-left sm:w-[158px]"
                >
                  <TiltCover hoverScale={1} maxTilt={4.5} className="aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                    {song.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrl(song.coverUrl, 160)}
                        alt=""
                        loading={idx < 5 ? "eager" : "lazy"}
                        fetchPriority={idx < 3 ? "high" : "auto"}
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-3xl text-label-3">♪</div>
                    )}
                    <span
                      className={`absolute bottom-2 right-2 grid size-8 place-items-center rounded-full text-xs text-white backdrop-blur-md transition-opacity ${
                        isCurrent && playing ? "bg-[var(--tint)] opacity-100" : "bg-black/60 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      {isCurrent && playing ? "❚❚" : "▶"}
                    </span>
                  </TiltCover>
                  <span className="sr-only">{`Play ${song.title} by ${song.artist}`}</span>
                  <p className={`mt-2 truncate text-[13px] font-medium ${isCurrent ? "text-[var(--tint-text)]" : "text-label"}`}>
                    {song.title}
                  </p>
                  <p className="truncate text-[12px] text-label-3">{song.artist}</p>
                </button>
              );
            })}
          </Shelf>
        )}

        {/* Featured Albums (real albums from library — tap opens album, corner button plays immediately) */}
        {albumGroups.length > 0 && (
          <Shelf title={t("home.featuredAlbums")} onSeeAll={() => onNavigate("albums")}>
            {albumGroups.map((group, idx) => (
              <div
                key={group.key}
                style={{ ["--i" as string]: Math.min(idx, 12), scrollSnapAlign: "start" }}
                className="group relative w-[154px] shrink-0 sm:w-[166px]"
              >
                <button
                  type="button"
                  onClick={() => onOpenGroup(group)}
                  className="press block w-full text-left"
                >
                  <TiltCover hoverScale={1} maxTilt={4.5} className="aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                    {group.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrl(group.coverUrl, 320)}
                        alt=""
                        loading={idx < 4 ? "eager" : "lazy"}
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-3xl text-label-3">♪</div>
                    )}
                  </TiltCover>
                  <p className="mt-2 truncate text-[13px] font-medium text-label">{group.name}</p>
                  <p className="truncate text-[12px] text-label-3">{group.detail}</p>
                </button>
                <button
                  type="button"
                  aria-label={`Play ${group.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayAlbum(group.songs);
                  }}
                  className="press absolute right-2 top-[114px] grid size-8 place-items-center rounded-full bg-black/65 text-xs text-white opacity-0 backdrop-blur-md transition-opacity hover:bg-[var(--tint)] group-hover:opacity-100 sm:top-[126px]"
                >
                  ▶
                </button>
              </div>
            ))}
          </Shelf>
        )}

        {/* Your Artists (circular portraits from real library) */}
        {artistGroups.length > 0 && (
          <Shelf title={t("home.topArtists")} onSeeAll={() => onNavigate("artists")}>
            {artistGroups.map((artist, idx) => (
              <button
                key={artist.key}
                type="button"
                onClick={() => onOpenGroup(artist)}
                style={{ ["--i" as string]: Math.min(idx, 12), scrollSnapAlign: "start" }}
                className="press group w-[112px] shrink-0 text-center sm:w-[124px]"
              >
                <div className="relative mx-auto aspect-square w-full overflow-hidden rounded-full border border-white/[0.08] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                  {artist.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(artist.coverUrl, 160)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-2xl font-semibold text-label-3">
                      {artist.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                </div>
                <p className="mt-2 truncate text-[13px] font-medium text-label">{artist.name}</p>
                <p className="truncate text-[11.5px] text-label-3">
                  {t("home.songsCount", { count: artist.songs.length })}
                </p>
              </button>
            ))}
          </Shelf>
        )}
      </div>
    </section>
  );
}

export default memo(HomeView);
