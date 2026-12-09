"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Song } from "../types";
import { fmtTime } from "@/lib/client";

interface LyricLine {
  time: number;
  text: string;
}

interface LyricsResponse {
  synced: boolean;
  lines: LyricLine[];
  plain: string;
  source: "lrclib" | "netease" | "none";
}

interface FullscreenPlayerProps {
  song: Song;
  upNext: Song[];
  playing: boolean;
  shuffle: boolean;
  progress: number;
  duration: number;
  volume: number;
  onClose: () => void;
  onTogglePlay: () => void;
  onToggleShuffle: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (v: number) => void;
  onSelectSong: (song: Song) => void;
}

export default function FullscreenPlayer({
  song,
  upNext,
  playing,
  shuffle,
  progress,
  duration,
  volume,
  onClose,
  onTogglePlay,
  onToggleShuffle,
  onNext,
  onPrev,
  onSeek,
  onVolume,
  onSelectSong,
}: FullscreenPlayerProps) {
  const [rightTab, setRightTab] = useState<"lyrics" | "queue">("lyrics");
  const [mobileMode, setMobileMode] = useState<"artwork" | "lyrics" | "queue">("artwork");
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loadingLyrics, setLoadingLyrics] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [closing, setClosing] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const mobileActiveLineRef = useRef<HTMLButtonElement | null>(null);

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    setTimeout(() => onClose(), 230);
  }, [closing, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
      else if (e.key === " " && document.activeElement?.tagName !== "BUTTON") {
        e.preventDefault();
        onTogglePlay();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose, onTogglePlay]);

  useEffect(() => {
    let cancelled = false;
    setLoadingLyrics(true);
    setLyrics(null);
    const params = new URLSearchParams({
      id: song.id,
      title: song.title,
      artist: song.artist || "",
      album: song.album || "",
      duration: String(Math.round(duration || song.duration || 0)),
    });
    fetch(`/api/lyrics?${params.toString()}`)
      .then((r) => r.json())
      .then((data: LyricsResponse) => {
        if (!cancelled) setLyrics(data);
      })
      .catch(() => {
        if (!cancelled) setLyrics({ synced: false, lines: [], plain: "", source: "none" });
      })
      .finally(() => {
        if (!cancelled) setLoadingLyrics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [song.id, song.title, song.artist, song.album, song.duration, duration]);

  const activeIdx = useMemo(() => {
    if (!lyrics?.lines?.length) return -1;
    if (!lyrics.synced) return 0;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (progress + 0.25 >= lyrics.lines[i].time) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, progress]);

  useEffect(() => {
    if (rightTab === "lyrics" && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (mobileMode === "lyrics" && mobileActiveLineRef.current) {
      mobileActiveLineRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeIdx, rightTab, mobileMode]);

  const pct = duration ? Math.min(100, (progress / duration) * 100) : 0;

  function seekPointer(clientX: number, el: HTMLElement) {
    if (!duration) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    onSeek(ratio * duration);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Fullscreen player: ${song.title}`}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#12100f] text-white"
      style={{
        animation: closing
          ? "oto-fs-out 230ms var(--ease-standard) forwards"
          : "oto-fs-in 340ms var(--ease-enter) both",
      }}
    >
      {/* Living Multi-Layer Ambient Color Mesh from Album Art */}
      {song.coverUrl ? (
        <div key={song.id} className="pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-700">
          {/* Primary cover color wash */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={song.coverUrl}
            alt=""
            aria-hidden
            className="absolute inset-0 h-full w-full object-cover opacity-90 blur-[100px] saturate-[2.1] brightness-[0.68]"
            style={{ animation: "oto-ambient-drift-a 24s ease-in-out infinite alternate" }}
          />
          {/* Secondary rotated cover layer for Apple Music multi-hue mesh */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={song.coverUrl}
            alt=""
            aria-hidden
            className="absolute inset-0 h-full w-full object-cover opacity-60 mix-blend-screen blur-[120px] saturate-[2.2] brightness-[0.55]"
            style={{ animation: "oto-ambient-drift-b 30s ease-in-out infinite alternate" }}
          />
          {/* Subtle readability vignette so white lyrics stay crisp on bright covers */}
          <div
            aria-hidden
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(135deg, rgba(8,8,12,0.22) 0%, rgba(10,10,14,0.34) 55%, rgba(6,6,10,0.52) 100%)",
            }}
          />
        </div>
      ) : (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background: "radial-gradient(circle at 30% 30%, #4b2d24 0%, #1c181a 55%, #0e0e10 100%)",
          }}
        />
      )}

      {/* ==================== MOBILE LAYOUT (< 768px, iOS Apple Music Sheet) ==================== */}
      <div
        className="relative z-10 flex min-h-0 flex-1 flex-col px-6 pb-6 pt-3 md:hidden"
        style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
      >
        {/* Top Drag Handle (tap to dismiss) */}
        <button
          type="button"
          onClick={requestClose}
          aria-label="Close player"
          className="mx-auto mb-3 flex h-6 w-20 items-center justify-center"
        >
          <span className="h-1 w-10 rounded-full bg-white/35" />
        </button>

        {mobileMode === "artwork" ? (
          /* Mode A: Big Centered Artwork */
          <div className="flex min-h-0 flex-1 flex-col justify-center">
            <div
              className="mx-auto aspect-square w-full max-w-[310px] overflow-hidden rounded-[18px] bg-white/10"
              style={{
                transform: playing ? "scale(1)" : "scale(0.82)",
                boxShadow: playing
                  ? "0 28px 68px rgba(0, 0, 0, 0.62)"
                  : "0 12px 28px rgba(0, 0, 0, 0.38)",
                transition: "transform 480ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 480ms ease",
              }}
            >
              {song.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={song.coverUrl} alt={`${song.album} cover`} className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center text-6xl text-white/40">♪</div>
              )}
            </div>

            <div className="mt-7 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate text-[20px] font-bold tracking-tight text-white">{song.title}</h2>
                <p className="mt-0.5 truncate text-[16px] text-white/70">{song.artist}</p>
              </div>
              <button
                onClick={requestClose}
                aria-label="Minimize"
                className="press grid size-8 shrink-0 place-items-center rounded-full bg-white/12 text-white/85"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            </div>
          </div>
        ) : mobileMode === "lyrics" ? (
          /* Mode B: Compact Header + Full Synced Lyrics */
          <div className="flex min-h-0 flex-1 flex-col">
            <button
              type="button"
              onClick={() => setMobileMode("artwork")}
              className="mb-4 flex items-center gap-3 text-left"
            >
              {song.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={song.coverUrl} alt="" className="size-12 shrink-0 rounded-[10px] object-cover shadow-md" />
              ) : (
                <span className="grid size-12 shrink-0 place-items-center rounded-[10px] bg-white/10 text-white/60">♪</span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] font-bold text-white">{song.title}</p>
                <p className="truncate text-[13px] text-white/70">{song.artist}</p>
              </div>
            </button>

            <div
              className="no-scrollbar flex-1 overflow-y-auto py-6"
              style={{ maskImage: "linear-gradient(to bottom, transparent 0%, black 10%, black 90%, transparent 100%)" }}
            >
              {loadingLyrics ? (
                <div className="space-y-4 py-8">
                  <div className="h-7 w-4/5 animate-pulse rounded bg-white/12" />
                  <div className="h-7 w-3/5 animate-pulse rounded bg-white/10" />
                  <div className="h-7 w-2/3 animate-pulse rounded bg-white/8" />
                </div>
              ) : lyrics && lyrics.lines.length > 0 ? (
                <div className="space-y-5">
                  {lyrics.lines.map((line, i) => {
                    const isActive = lyrics.synced ? i === activeIdx : true;
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={isActive && lyrics.synced ? mobileActiveLineRef : undefined}
                        onClick={() => {
                          if (lyrics.synced) onSeek(line.time);
                        }}
                        className={`block w-full text-left font-bold leading-[1.3] transition-all duration-300 ${
                          isActive ? "text-[24px] text-white opacity-100" : "text-[21px] text-white/38 blur-[0.6px]"
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className="text-lg font-semibold text-white/65">No lyrics found</p>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Mode C: Mobile Up Next Queue */
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-white/70">Playing Next</h3>
              <button onClick={() => setMobileMode("artwork")} className="text-xs font-semibold text-white/70">
                Done
              </button>
            </div>
            <div className="no-scrollbar flex-1 overflow-y-auto pb-4">
              <ul className="space-y-2" role="list">
                {upNext.map((item) => (
                  <li key={item.id}>
                    <button
                      onClick={() => onSelectSong(item)}
                      className="flex w-full items-center gap-3 rounded-xl bg-white/[0.08] p-2.5 text-left"
                    >
                      {item.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.coverUrl} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white/10 text-white/50">♪</span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{item.title}</p>
                        <p className="truncate text-xs text-white/65">{item.artist}</p>
                      </div>
                      <span className="t-caption-2 tabular text-white/55">{fmtTime(item.duration)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* Mobile Bottom Controls: Scrubber + Large Transport + Volume + Lyrics/Queue Toggles */}
        <div className="mt-4 shrink-0">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(progress)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setScrubbing(true);
              seekPointer(e.clientX, e.currentTarget);
            }}
            onPointerMove={(e) => {
              if (scrubbing) seekPointer(e.clientX, e.currentTarget);
            }}
            onPointerUp={(e) => {
              seekPointer(e.clientX, e.currentTarget);
              setScrubbing(false);
            }}
            className="flex h-5 cursor-pointer items-center"
          >
            <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/25">
              <div className="h-full rounded-full bg-white/95" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <div className="t-caption-2 tabular flex justify-between text-white/60">
            <span>{fmtTime(progress)}</span>
            <span>-{fmtTime(Math.max(0, duration - progress))}</span>
          </div>

          <div className="mt-3 flex items-center justify-center gap-10">
            <button onClick={onPrev} aria-label="Previous" className="press grid size-12 place-items-center text-white/95">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                <path d="M11 19V5l-9 7 9 7zm11 0V5l-9 7 9 7z" />
              </svg>
            </button>
            <button onClick={onTogglePlay} aria-label={playing ? "Pause" : "Play"} className="press grid size-16 place-items-center text-white">
              {playing ? (
                <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="4" width="4.5" height="16" rx="1.4" />
                  <rect x="13.5" y="4" width="4.5" height="16" rx="1.4" />
                </svg>
              ) : (
                <svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="7 4 20 12 7 20 7 4" />
                </svg>
              )}
            </button>
            <button onClick={onNext} aria-label="Next" className="press grid size-12 place-items-center text-white/95">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                <path d="M13 5v14l9-7-9-7zM2 5v14l9-7-9-7z" />
              </svg>
            </button>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <svg className="size-3.5 shrink-0 text-white/60" viewBox="0 0 24 24" fill="currentColor">
              <path d="M11 5L6 9H2v6h4l5 4V5z" />
            </svg>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Volume"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(volume * 100)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
              }}
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                const rect = e.currentTarget.getBoundingClientRect();
                onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
              }}
              className="h-[5px] flex-1 cursor-pointer overflow-hidden rounded-full bg-white/25"
            >
              <div className="h-full rounded-full bg-white" style={{ width: `${Math.round(volume * 100)}%` }} />
            </div>
            <svg className="size-4 shrink-0 text-white/75" viewBox="0 0 24 24" fill="currentColor">
              <path d="M11 5L6 9H2v6h4l5 4V5zm4.54 3.46a5 5 0 0 1 0 7.07l1.41 1.41a7 7 0 0 0 0-9.9l-1.41 1.42z" />
            </svg>
          </div>

          <div className="mt-5 flex items-center justify-around">
            <button
              onClick={() => setMobileMode((m) => (m === "lyrics" ? "artwork" : "lyrics"))}
              aria-label="Lyrics"
              className={`press grid size-10 place-items-center rounded-full transition-colors ${
                mobileMode === "lyrics" ? "bg-white text-black" : "text-white/75"
              }`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </button>
            <button
              onClick={onToggleShuffle}
              aria-label="Shuffle"
              className={`press grid size-10 place-items-center rounded-full ${
                shuffle ? "bg-white/20 text-[var(--tint-text)]" : "text-white/75"
              }`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
            </button>
            <button
              onClick={() => setMobileMode((m) => (m === "queue" ? "artwork" : "queue"))}
              aria-label="Queue"
              className={`press grid size-10 place-items-center rounded-full transition-colors ${
                mobileMode === "queue" ? "bg-white text-black" : "text-white/75"
              }`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <circle cx="4" cy="6" r="1" />
                <circle cx="4" cy="12" r="1" />
                <circle cx="4" cy="18" r="1" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* ==================== DESKTOP LAYOUT (>= 768px) ==================== */}
      <div className="relative z-10 hidden items-center justify-between px-6 pt-5 md:flex">
        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/25 p-1 backdrop-blur-2xl">
          <button
            onClick={requestClose}
            aria-label="Close fullscreen"
            title="Close (Esc)"
            className="press grid size-8 place-items-center rounded-full text-white/85 hover:bg-white/15 hover:text-white"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="flex items-center gap-2.5 rounded-full border border-white/15 bg-black/25 px-3.5 py-2 backdrop-blur-2xl">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Volume"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(volume * 100)}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const rect = e.currentTarget.getBoundingClientRect();
              onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
            }}
            onPointerMove={(e) => {
              if (e.buttons !== 1) return;
              const rect = e.currentTarget.getBoundingClientRect();
              onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
            }}
            className="h-[6px] w-24 cursor-pointer overflow-hidden rounded-full bg-white/25"
          >
            <div className="h-full rounded-full bg-white" style={{ width: `${Math.round(volume * 100)}%` }} />
          </div>
          <svg className="size-4 text-white/90" viewBox="0 0 24 24" fill="currentColor">
            <path d="M11 5L6 9H2v6h4l5 4V5zm4.54 3.46a5 5 0 0 1 0 7.07l1.41 1.41a7 7 0 0 0 0-9.9l-1.41 1.42z" />
          </svg>
        </div>
      </div>

      <div className="relative z-10 mx-auto hidden min-h-0 w-full max-w-[1220px] flex-1 flex-row items-center gap-16 px-14 py-6 md:flex">
        <div className="flex w-full max-w-[360px] shrink-0 flex-col">
          <div
            className="mx-auto aspect-square w-full overflow-hidden rounded-[16px] bg-white/10"
            style={{
              transform: playing ? "scale(1)" : "scale(0.82)",
              boxShadow: playing
                ? "0 28px 72px rgba(0, 0, 0, 0.62)"
                : "0 12px 30px rgba(0, 0, 0, 0.36)",
              transition: "transform 480ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 480ms ease",
            }}
          >
            {song.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={song.coverUrl} alt={`${song.album} cover`} className="h-full w-full object-cover" />
            ) : (
              <div className="grid h-full w-full place-items-center text-6xl text-white/40">♪</div>
            )}
          </div>

          <div className="mt-6">
            <h2 className="truncate text-[20px] font-bold tracking-tight text-white">{song.title}</h2>
            <p className="mt-0.5 truncate text-[15px] text-white/70">
              {song.artist}
              {song.album && song.album !== "Unknown Album" ? ` — ${song.album}` : ""}
            </p>
          </div>

          <div className="mt-5">
            <div
              role="slider"
              tabIndex={0}
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(progress)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setScrubbing(true);
                seekPointer(e.clientX, e.currentTarget);
              }}
              onPointerMove={(e) => {
                if (scrubbing) seekPointer(e.clientX, e.currentTarget);
              }}
              onPointerUp={(e) => {
                seekPointer(e.clientX, e.currentTarget);
                setScrubbing(false);
              }}
              className="group flex h-4 cursor-pointer items-center"
            >
              <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/25 transition-all group-hover:h-[7px]">
                <div className="h-full rounded-full bg-white/95" style={{ width: `${pct}%` }} />
              </div>
            </div>
            <div className="t-caption-2 tabular flex justify-between text-white/60">
              <span>{fmtTime(progress)}</span>
              <span>-{fmtTime(Math.max(0, duration - progress))}</span>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between px-2">
            <button
              onClick={onToggleShuffle}
              aria-label="Shuffle"
              className={`press grid size-9 place-items-center rounded-full hover:bg-white/10 ${
                shuffle ? "text-[var(--tint-text)]" : "text-white/55 hover:text-white"
              }`}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
            </button>
            <button onClick={onPrev} aria-label="Previous" className="press grid size-11 place-items-center rounded-full text-white/90 hover:bg-white/10">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <path d="M11 19V5l-9 7 9 7zm11 0V5l-9 7 9 7z" />
              </svg>
            </button>
            <button onClick={onTogglePlay} aria-label={playing ? "Pause" : "Play"} className="press grid size-14 place-items-center rounded-full text-white hover:bg-white/12">
              {playing ? (
                <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="4" width="4.5" height="16" rx="1.4" />
                  <rect x="13.5" y="4" width="4.5" height="16" rx="1.4" />
                </svg>
              ) : (
                <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="7 4 20 12 7 20 7 4" />
                </svg>
              )}
            </button>
            <button onClick={onNext} aria-label="Next" className="press grid size-11 place-items-center rounded-full text-white/90 hover:bg-white/10">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <path d="M13 5v14l9-7-9-7zM2 5v14l9-7-9-7z" />
              </svg>
            </button>
            <button
              onClick={() => setRightTab((t) => (t === "lyrics" ? "queue" : "lyrics"))}
              aria-label="Toggle queue"
              className={`press grid size-9 place-items-center rounded-full hover:bg-white/10 ${
                rightTab === "queue" ? "text-white" : "text-white/55 hover:text-white"
              }`}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <circle cx="4" cy="6" r="1" />
                <circle cx="4" cy="12" r="1" />
                <circle cx="4" cy="18" r="1" />
              </svg>
            </button>
          </div>
        </div>

        <div className="flex min-h-0 w-full flex-1 flex-col self-stretch overflow-hidden">
          {rightTab === "lyrics" ? (
            <div className="no-scrollbar flex-1 overflow-y-auto py-16 pr-2" style={{ maskImage: "linear-gradient(to bottom, transparent 0%, black 12%, black 88%, transparent 100%)" }}>
              {loadingLyrics ? (
                <div className="space-y-6 py-12">
                  <div className="h-8 w-3/4 animate-pulse rounded-lg bg-white/12" />
                  <div className="h-8 w-1/2 animate-pulse rounded-lg bg-white/10" />
                  <div className="h-8 w-2/3 animate-pulse rounded-lg bg-white/8" />
                </div>
              ) : lyrics && lyrics.lines.length > 0 ? (
                <div className="space-y-6">
                  {lyrics.synced && activeIdx === -1 && (
                    <div className="flex items-center gap-2.5 py-2">
                      <span className="size-2.5 animate-pulse rounded-full bg-white/85" />
                      <span className="size-2.5 animate-pulse rounded-full bg-white/55" style={{ animationDelay: "180ms" }} />
                      <span className="size-2.5 animate-pulse rounded-full bg-white/30" style={{ animationDelay: "360ms" }} />
                    </div>
                  )}
                  {lyrics.lines.map((line, i) => {
                    const isActive = lyrics.synced ? i === activeIdx : true;
                    const dist = lyrics.synced ? Math.abs(i - Math.max(0, activeIdx)) : 0;
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={isActive && lyrics.synced ? activeLineRef : undefined}
                        onClick={() => {
                          if (lyrics.synced) onSeek(line.time);
                        }}
                        className={`block w-full origin-left text-left font-bold leading-[1.28] tracking-tight transition-all duration-300 ${
                          isActive
                            ? "text-[34px] text-white opacity-100 blur-0"
                            : dist <= 2
                              ? "text-[28px] text-white/42 blur-[0.8px] hover:text-white/80 hover:blur-0"
                              : "text-[28px] text-white/25 blur-[1.4px] hover:text-white/75 hover:blur-0"
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })}
                  <p className="pt-6 text-xs text-white/35">
                    Lyrics via {lyrics.source === "lrclib" ? "LRCLIB" : "NetEase"} · {lyrics.synced ? "Time-synced" : "Static"}
                  </p>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <p className="text-xl font-semibold text-white/60">No lyrics found</p>
                  <p className="mt-2 text-sm text-white/40">Searched LRCLIB &amp; NetEase for “{song.title}”</p>
                </div>
              )}
            </div>
          ) : (
            <div className="no-scrollbar flex-1 overflow-y-auto py-6">
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white/60">Up Next</h3>
              <ul className="cascade space-y-2" role="list">
                {upNext.map((item, idx) => (
                  <li key={item.id} style={{ ["--i" as string]: Math.min(idx, 10) }}>
                    <button
                      onClick={() => onSelectSong(item)}
                      className="flex w-full items-center gap-3 rounded-xl bg-white/[0.06] p-2.5 text-left transition-colors hover:bg-white/[0.14]"
                    >
                      {item.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.coverUrl} alt="" className="size-11 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-white/10 text-white/50">♪</span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">{item.title}</p>
                        <p className="truncate text-xs text-white/65">{item.artist}</p>
                      </div>
                      <span className="t-caption-2 tabular text-white/55">{fmtTime(item.duration)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10 hidden justify-end px-6 pb-5 md:flex">
        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/30 p-1 backdrop-blur-2xl">
          <button
            onClick={() => setRightTab("lyrics")}
            aria-label="Lyrics"
            className={`press grid size-8 place-items-center rounded-full transition-colors ${
              rightTab === "lyrics" ? "bg-white text-black" : "text-white/75 hover:bg-white/10"
            }`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </button>
          <button
            onClick={() => setRightTab("queue")}
            aria-label="Up Next Queue"
            className={`press grid size-8 place-items-center rounded-full transition-colors ${
              rightTab === "queue" ? "bg-white text-black" : "text-white/75 hover:bg-white/10"
            }`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <circle cx="4" cy="6" r="1" />
              <circle cx="4" cy="12" r="1" />
              <circle cx="4" cy="18" r="1" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
