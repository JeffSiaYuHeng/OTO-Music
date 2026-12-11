"use client";

import { memo, useMemo, useRef } from "react";
import { thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { usePwaInstall } from "@/lib/pwa-install";
import type { Song } from "../types";
import type { LibraryView } from "./Sidebar";

interface HomeViewProps {
  songs: Song[];
  currentId?: string;
  playing: boolean;
  onPlay: (song: Song) => void;
  onPlayAlbum: (albumSongs: Song[]) => void;
  onShuffleAll: () => void;
  onNavigate: (view: LibraryView) => void;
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
      {/* The visual height is the 22px heading, well under the 44pt touch
          minimum; hit-44 expands the tappable area without moving anything. */}
      {onSeeAll ? (
        <button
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
          aria-label={`Scroll ${title} left`}
          onClick={() => ref.current?.scrollBy({ left: -520, behavior: "smooth" })}
          className="press hidden sm:grid absolute left-2 top-1/2 z-10 size-9 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/60 text-white opacity-0 backdrop-blur-md transition-opacity duration-200 hover:bg-black/80 group-hover/shelf:opacity-100"
        >
          <ChevronLeft />
        </button>
        <button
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

function HomeView({
  songs,
  currentId,
  playing,
  onPlay,
  onPlayAlbum,
  onShuffleAll,
  onNavigate,
}: HomeViewProps) {
  const { t } = useLanguage();
  const { isStandalone, installed, triggerInstall } = usePwaInstall();
  const showInstallBtn = !isStandalone && !installed;
  const recentSongs = useMemo(
    () => [...songs].sort((a, b) => b.addedAt - a.addedAt).slice(0, 16),
    [songs],
  );

  const featuredAlbums = useMemo(() => {
    const map = new Map<string, { album: string; artist: string; coverUrl?: string; year?: number; songs: Song[] }>();
    for (const s of songs) {
      const key = s.album && s.album !== "Unknown Album" ? s.album : s.title;
      const existing = map.get(key);
      if (existing) {
        existing.songs.push(s);
        if (!existing.coverUrl && s.coverUrl) existing.coverUrl = s.coverUrl;
      } else {
        map.set(key, {
          album: key,
          artist: s.artist || "Unknown Artist",
          coverUrl: s.coverUrl,
          year: s.year,
          songs: [s],
        });
      }
    }
    return Array.from(map.values())
      .filter((a) => Boolean(a.coverUrl))
      .slice(0, 16);
  }, [songs]);

  const topPickAlbums = featuredAlbums.slice(0, 6);
  const heavyRotationNames = useMemo(
    () => Array.from(new Set(songs.slice(0, 20).map((s) => s.artist).filter(Boolean))).slice(0, 5).join(", "),
    [songs],
  );

  return (
    <section className="view-enter flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Home">
      <div
        className="no-scrollbar md:scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden px-4 pb-36 md:px-9 md:pb-28"
        style={{ paddingTop: "max(var(--space-6), env(safe-area-inset-top))" }}
      >
        <div className="flex items-end justify-between gap-3">
          <h1 className="t-title-large font-bold tracking-tight text-label">{t("nav.home")}</h1>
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

        {/* Top Picks for You */}
        <Shelf title={t("home.madeForYou")}>
          {/* Card 1: Personal Station */}
          <button
            onClick={onShuffleAll}
            style={{
              ["--i" as string]: 0,
              scrollSnapAlign: "start",
              background: "linear-gradient(145deg, #ff6a00 0%, #fa233b 52%, #b80f4c 100%)",
            }}
            aria-label="Play Your Station"
            className="press group relative flex aspect-[3/4] w-[206px] shrink-0 flex-col justify-between overflow-hidden rounded-[16px] p-4 text-left shadow-[0_14px_34px_rgb(0_0_0/0.38)] sm:w-[224px]"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-tight text-white/90">♪ OTO Music</span>
              <span className="grid size-8 place-items-center rounded-full bg-black/35 text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                ▶
              </span>
            </div>
            <div
              aria-hidden
              className="pointer-events-none absolute -right-10 top-1/2 h-44 w-44 -translate-y-1/2 rotate-45 rounded-3xl bg-white/15"
            />
            <div className="relative z-10">
              <p className="text-[11px] font-medium text-white/80">{t("home.madeForYou")}</p>
              <p className="mt-0.5 text-base font-bold leading-tight text-white">{t("home.station")}</p>
            </div>
          </button>

          {/* Card 2: Heavy Rotation */}
          <button
            onClick={() => (recentSongs.length ? onPlayAlbum(recentSongs) : onShuffleAll())}
            style={{
              ["--i" as string]: 1,
              scrollSnapAlign: "start",
              background: "radial-gradient(circle at 35% 30%, #ffd54f 0%, #ff8c00 48%, #d84315 100%)",
            }}
            className="press group relative flex aspect-[3/4] w-[206px] shrink-0 flex-col justify-between overflow-hidden rounded-[16px] p-4 text-left shadow-[0_14px_34px_rgb(0_0_0/0.38)] sm:w-[224px]"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold tracking-tight text-white/90">♪ OTO Music</span>
              <span className="grid size-8 place-items-center rounded-full bg-black/35 text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                ▶
              </span>
            </div>
            <div className="relative z-10 my-auto">
              <p className="text-[30px] font-extrabold leading-[1.02] tracking-tight text-white drop-shadow">
                Heavy
                <br />
                Rotation
              </p>
            </div>
            <div className="relative z-10">
              <p className="text-[11px] font-medium text-white/85">{t("home.madeForYou")}</p>
              <p className="mt-0.5 line-clamp-2 text-[12px] font-semibold leading-snug text-white">
                {heavyRotationNames || t("home.mostPlayed")}
              </p>
            </div>
          </button>

          {/* Cards 3..8: Featured Albums */}
          {topPickAlbums.map((item, idx) => (
            <button
              key={item.album}
              onClick={() => onPlayAlbum(item.songs)}
              style={{ ["--i" as string]: Math.min(idx + 2, 10), scrollSnapAlign: "start" }}
              className="press group relative flex aspect-[3/4] w-[206px] shrink-0 flex-col justify-between overflow-hidden rounded-[16px] bg-surface p-4 text-left shadow-[0_14px_34px_rgb(0_0_0/0.38)] sm:w-[224px]"
            >
              {item.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={thumbUrl(item.coverUrl, 320)}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
              )}
              <div
                aria-hidden
                className="absolute inset-0"
                style={{
                  background: "linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.22) 48%, rgba(0,0,0,0.18) 100%)",
                }}
              />
              <div className="relative z-10 flex justify-end">
                <span className="grid size-8 place-items-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                  ▶
                </span>
              </div>
              <div className="relative z-10">
                <p className="text-[11px] font-medium text-white/75">
                  {item.year ? `${item.year} · Featured` : "Featured Album"}
                </p>
                <p className="mt-0.5 truncate text-[15px] font-bold text-white">{item.album}</p>
                <p className="truncate text-[12px] text-white/80">{item.artist}</p>
              </div>
            </button>
          ))}
        </Shelf>

        {/* Recently Added */}
        <Shelf title={t("home.recentlyAdded")} onSeeAll={() => onNavigate("recent")}>
          {recentSongs.map((song, idx) => {
            const isCurrent = song.id === currentId;
            return (
              <button
                key={song.id}
                onClick={() => onPlay(song)}
                style={{ ["--i" as string]: Math.min(idx, 12), scrollSnapAlign: "start" }}
                className="press group w-[154px] shrink-0 text-left sm:w-[166px]"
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
                <p className={`mt-2 truncate text-[13px] font-medium ${isCurrent ? "text-accent-text" : "text-label"}`}>
                  {song.title}
                </p>
                <p className="truncate text-[12px] text-label-3">{song.artist}</p>
              </button>
            );
          })}
        </Shelf>

        {/* Albums For You */}
        {featuredAlbums.length > 0 && (
          <Shelf title={t("home.albumsForYou")} onSeeAll={() => onNavigate("albums")}>
            {featuredAlbums.map((item, idx) => (
              <button
                key={item.album}
                onClick={() => onPlayAlbum(item.songs)}
                style={{ ["--i" as string]: Math.min(idx, 12), scrollSnapAlign: "start" }}
                className="press group w-[154px] shrink-0 text-left sm:w-[166px]"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-[12px] bg-surface shadow-[0_8px_20px_rgb(0_0_0/0.35)]">
                  {item.coverUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(item.coverUrl, 320)}
                      alt=""
                      loading={idx < 4 ? "eager" : "lazy"}
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  <span className="absolute bottom-2 right-2 grid size-8 place-items-center rounded-full bg-black/60 text-xs text-white opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                    ▶
                  </span>
                </div>
                <span className="sr-only">{`Open ${item.album} by ${item.artist}`}</span>
                <p className="mt-2 truncate text-[13px] font-medium text-label">{item.album}</p>
                <p className="truncate text-[12px] text-label-3">{item.artist}</p>
              </button>
            ))}
          </Shelf>
        )}
      </div>
    </section>
  );
}

export default memo(HomeView);
