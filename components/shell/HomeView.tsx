"use client";

import { memo, useMemo, useRef } from "react";
import { thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { useOffline } from "@/lib/offline";
import { usePwaInstall } from "@/lib/pwa-install";
import { groupByAlbum, groupByArtist, type Group } from "@/src/library/collections";
import type { Song } from "../types";
import type { LibraryView } from "./Sidebar";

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
  const { cachedIds } = useOffline();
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
      icon: React.ReactNode;
      onOpen: () => void;
    }> = [
      {
        id: "favorites",
        title: t("nav.favorites"),
        subtitle: t("home.songsCount", { count: favoriteIds.size }),
        icon: (
          <div className="grid size-full place-items-center bg-gradient-to-br from-[#ff3b5c] to-[#b80f4c] text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
          </div>
        ),
        onOpen: () => onSelectPlaylist(FAV_PLAYLIST),
      },
      {
        id: "offline",
        title: t("offline.navLabel"),
        subtitle: t("home.songsCount", { count: cachedIds.size }),
        icon: (
          <div className="grid size-full place-items-center bg-gradient-to-br from-[#1db954] to-[#0d7a38] text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 4v11" />
              <polyline points="7.5 10.5 12 15 16.5 10.5" />
              <path d="M5 19.5h14" />
            </svg>
          </div>
        ),
        onOpen: () => onNavigate("offline"),
      },
      {
        id: "songs",
        title: t("nav.songs"),
        subtitle: t("home.songsCount", { count: songs.length }),
        icon: (
          <div className="grid size-full place-items-center bg-gradient-to-br from-[#5856d6] to-[#2c2a8a] text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M9 17.5V5.5l11-2v12" />
              <circle cx="6.5" cy="17.5" r="2.5" />
              <circle cx="17.5" cy="15.5" r="2.5" />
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
        icon: <PlaylistCollage covers={pl.covers} />,
        onOpen: () => onSelectPlaylist(pl.name),
      });
    }

    if (tiles.length < 4) {
      tiles.push({
        id: "recent",
        title: t("nav.recent"),
        subtitle: t("home.songsCount", { count: Math.min(songs.length, 200) }),
        icon: (
          <div className="grid size-full place-items-center bg-gradient-to-br from-[#ff9500] to-[#c9510c] text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="8.5" />
              <polyline points="12 7.5 12 12 15 13.8" />
            </svg>
          </div>
        ),
        onOpen: () => onNavigate("recent"),
      });
    }

    return tiles;
  }, [t, favoriteIds.size, cachedIds.size, songs.length, customPlaylists, onSelectPlaylist, onNavigate]);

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

        {/* Quick-Access Library & Playlists Grid (replaces generic Made For You cards) */}
        <div className="mt-5 grid grid-cols-2 gap-2.5 lg:grid-cols-3">
          {quickTiles.map((tile) => (
            <button
              key={tile.id}
              type="button"
              onClick={tile.onOpen}
              className="press group flex h-[58px] items-center gap-3 overflow-hidden rounded-[12px] border border-white/[0.07] bg-white/[0.05] pr-3 text-left transition-colors hover:bg-white/[0.10] active:bg-white/[0.12]"
            >
              <div className="size-[58px] shrink-0 overflow-hidden bg-surface-2">
                {tile.icon}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold leading-tight text-label">
                  {tile.title}
                </p>
                <p className="mt-0.5 truncate text-[11.5px] text-label-3">
                  {tile.subtitle}
                </p>
              </div>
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
                  <div className="relative aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                    {song.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrl(song.coverUrl, 160)}
                        alt=""
                        loading={idx < 5 ? "eager" : "lazy"}
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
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
                  </div>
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
                  <div className="relative aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                    {song.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrl(song.coverUrl, 160)}
                        alt=""
                        loading={idx < 5 ? "eager" : "lazy"}
                        fetchPriority={idx < 3 ? "high" : "auto"}
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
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
                  </div>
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
                  <div className="relative aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                    {group.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrl(group.coverUrl, 320)}
                        alt=""
                        loading={idx < 4 ? "eager" : "lazy"}
                        decoding="async"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-3xl text-label-3">♪</div>
                    )}
                  </div>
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
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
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
