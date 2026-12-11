"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Song } from "../types";
import { getAccessKey, thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { usePlaybackClock } from "@/lib/playback-clock";

interface LyricLine {
  time: number;
  text: string;
}

interface LyricsResponse {
  synced: boolean;
  lines: LyricLine[];
  plain: string;
  source: "local" | "lrclib" | "netease" | "none";
}

interface RightDrawerProps {
  mode: "queue" | "lyrics";
  song?: Song;
  upNext: Song[];
  progress?: number;
  duration?: number;
  onSelectUpNext: (offset: number) => void;
  onMoveQueueItem?: (offset: number, direction: -1 | 1) => void;
  onRemoveFromQueue?: (offset: number) => void;
  onSeek: (seconds: number) => void;
  onOpenFullscreen: () => void;
  onClose: () => void;
}

export default function RightDrawer({
  mode,
  song,
  upNext,
  progress: progressProp,
  duration: durationProp,
  onSelectUpNext,
  onMoveQueueItem,
  onRemoveFromQueue,
  onSeek,
  onOpenFullscreen,
  onClose,
}: RightDrawerProps) {
  const { t } = useLanguage();
  const clock = usePlaybackClock();
  const progress = progressProp ?? clock.progress;
  const duration = durationProp ?? (clock.duration || song?.duration || 0);
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  // Destructure the fields the request needs. Depending on the `song` object
  // itself would retrigger the fetch on every render, because the player hands
  // down a new object each time.
  const songId = song?.id;
  const songTitle = song?.title;
  const songArtist = song?.artist;
  const songAlbum = song?.album;
  const songDuration = song?.duration;
  const seekDuration = duration;

  useEffect(() => {
    if (mode !== "lyrics" || !songId || !songTitle) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({
      id: songId,
      title: songTitle,
      artist: songArtist || "",
      album: songAlbum || "",
      duration: String(Math.round(songDuration || 0)),
    });
    const key = getAccessKey();
    fetch(`/api/lyrics?${params.toString()}`, {
      credentials: "same-origin",
      headers: key ? { "x-oto-key": key } : undefined,
    })
      .then((r) => {
        if (!r.ok) throw new Error("Lyrics request failed");
        return r.json();
      })
      .then((data: LyricsResponse) => {
        if (!cancelled) setLyrics(data);
      })
      .catch(() => {
        if (!cancelled) setLyrics({ synced: false, lines: [], plain: "", source: "none" });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, songId, songTitle, songArtist, songAlbum, songDuration]);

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
    if (mode === "lyrics" && activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeIdx, mode]);

  return (
    <aside
      aria-label={mode === "queue" ? "Continue Playing" : "Lyrics"}
      className="view-enter relative hidden h-full w-[308px] shrink-0 flex-col overflow-hidden border-l border-[var(--sep)] bg-[#161618] lg:flex"
    >
      {mode === "lyrics" && song?.coverUrl && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbUrl(song.coverUrl, 160)}
            alt=""
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-3xl saturate-150"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{ background: "linear-gradient(to bottom, rgba(20,20,22,0.5), rgba(16,16,18,0.92))" }}
          />
        </>
      )}

      <div className="relative z-10 flex items-center justify-between border-b border-[var(--sep)] px-4 py-3">
        <div>
          <h2 className="text-[13px] font-bold text-label">
            {mode === "queue" ? t("player.upNext") : t("player.lyrics")}
          </h2>
          {mode === "queue" && song && (
            <p className="t-caption-2 truncate text-label-3">From {song.album !== "Unknown Album" ? song.album : "Library"}</p>
          )}
        </div>
        <div className="flex items-center gap-1">
          {mode === "lyrics" && song && (
            <button
              onClick={onOpenFullscreen}
              title="Open Fullscreen"
              className="press rounded-full px-2 py-1 text-[11px] font-semibold text-label-2 hover:bg-white/10 hover:text-label"
            >
              Fullscreen
            </button>
          )}
          <button
            onClick={onClose}
            aria-label="Close panel"
            className="press grid size-7 place-items-center rounded-full text-label-3 hover:bg-white/10 hover:text-label"
          >
            ✕
          </button>
        </div>
      </div>

      {mode === "queue" ? (
        <div className="relative z-10 flex-1 overflow-y-auto scrollbar-thin px-2 py-2 pb-24">
          {upNext.length === 0 ? (
            <div className="flex h-full items-center justify-center px-6 text-center">
              <p className="t-footnote text-label-3">Play a song to see what is up next.</p>
            </div>
          ) : (
            <ul className="cascade space-y-0.5" role="list">
              {upNext.map((item, idx) => (
                <li
                  key={`${item.id}-${idx}`}
                  style={{ ["--i" as string]: Math.min(idx, 12) }}
                  className="group flex items-center gap-1 rounded-[10px] px-1.5 py-1 transition-colors hover:bg-white/8"
                >
                  <button
                    onClick={() => onSelectUpNext(idx)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 px-0.5 py-0.5 text-left"
                  >
                    {item.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.coverUrl} alt="" loading="lazy" className="size-10 shrink-0 rounded-[6px] object-cover" />
                    ) : (
                      <span className="grid size-10 shrink-0 place-items-center rounded-[6px] bg-surface-2 text-xs text-label-3">
                        ♪
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-label">{item.title}</p>
                      <p className="truncate text-[11.5px] text-label-3">
                        {item.artist}
                        {item.album && item.album !== "Unknown Album" ? ` — ${item.album}` : ""}
                      </p>
                    </div>
                  </button>
                  {(onMoveQueueItem || onRemoveFromQueue) && (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                      {onMoveQueueItem && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMoveQueueItem(idx, -1)}
                            aria-label={`Move ${item.title} up`}
                            title="Move up"
                            className="press grid size-6 place-items-center rounded-md text-label-3 hover:bg-white/10 hover:text-label disabled:opacity-25"
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="18 15 12 9 6 15" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            disabled={idx === upNext.length - 1}
                            onClick={() => onMoveQueueItem(idx, 1)}
                            aria-label={`Move ${item.title} down`}
                            title="Move down"
                            className="press grid size-6 place-items-center rounded-md text-label-3 hover:bg-white/10 hover:text-label disabled:opacity-25"
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="6 9 12 15 18 9" />
                            </svg>
                          </button>
                        </>
                      )}
                      {onRemoveFromQueue && (
                        <button
                          type="button"
                          onClick={() => onRemoveFromQueue(idx)}
                          aria-label={`Remove ${item.title} from queue`}
                          title="Remove from queue"
                          className="press grid size-6 place-items-center rounded-md text-label-3 hover:bg-white/10 hover:text-[var(--danger)]"
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                            <line x1="18" y1="6" x2="6" y2="18" />
                            <line x1="6" y1="6" x2="18" y2="18" />
                          </svg>
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="no-scrollbar relative z-10 flex-1 overflow-y-auto px-5 py-6 pb-24">
          {!song ? (
            <div className="flex h-full items-center justify-center text-center">
              <p className="t-footnote text-label-3">Play a song to see lyrics here.</p>
            </div>
          ) : loading ? (
            <div className="space-y-4 py-8">
              <div className="h-5 w-4/5 animate-pulse rounded bg-white/12" />
              <div className="h-5 w-3/5 animate-pulse rounded bg-white/10" />
              <div className="h-5 w-2/3 animate-pulse rounded bg-white/8" />
            </div>
          ) : lyrics && lyrics.lines.length > 0 ? (
            <div className="space-y-4">
              {lyrics.lines.map((line, i) => {
                const isActive = lyrics.synced ? i === activeIdx : true;
                return (
                  <button
                    key={`${line.time}-${i}`}
                    ref={isActive && lyrics.synced ? activeRef : undefined}
                    onClick={() => {
                      if (lyrics.synced) onSeek(line.time);
                    }}
                    className={`block w-full text-left font-bold leading-snug transition-all duration-300 ${
                      isActive ? "text-[18px] text-white" : "text-[16px] text-white/38 hover:text-white/75"
                    }`}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex h-full items-center justify-center text-center">
              <p className="t-footnote text-label-3">No lyrics available for this track.</p>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
