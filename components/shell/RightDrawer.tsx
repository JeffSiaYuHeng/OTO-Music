"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Song } from "../types";
import { getAccessKey, thumbUrl } from "@/lib/client";
import { getLyricOffset, setLyricOffset } from "@/lib/lyrics-offset";
import { useLanguage } from "@/lib/i18n";
import { usePlaybackClock } from "@/lib/playback-clock";
import { SortableQueueList } from "./SortableQueueList";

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
  open: boolean;
  mode: "queue" | "lyrics";
  song?: Song;
  upNext: Song[];
  progress?: number;
  duration?: number;
  onSelectUpNext: (offset: number) => void;
  onReorderQueue?: (fromOffset: number, toOffset: number) => void;
  onRemoveFromQueue?: (offset: number) => void;
  onSeek: (seconds: number) => void;
  onOpenFullscreen: () => void;
  onClose: () => void;
}

export default function RightDrawer({
  open,
  mode,
  song,
  upNext,
  progress: progressProp,
  duration: durationProp,
  onSelectUpNext,
  onReorderQueue,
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
  const [offsetSec, setOffsetSec] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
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
    setOffsetSec(getLyricOffset(songId));
  }, [songId]);

  const adjustOffset = useCallback(
    (delta: number) => {
      if (!songId) return;
      setOffsetSec((cur) => setLyricOffset(songId, delta === 0 ? 0 : cur + delta));
    },
    [songId],
  );

  useEffect(() => {
    if (!open || mode !== "lyrics" || !songId || !songTitle) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({
      id: songId,
      title: songTitle,
      artist: songArtist || "",
      album: songAlbum || "",
      duration: String(Math.round(songDuration || 0)),
    });
    if (refreshNonce > 0) params.set("refresh", "1");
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
  }, [open, mode, songId, songTitle, songArtist, songAlbum, songDuration, refreshNonce]);

  const activeIdx = useMemo(() => {
    if (!lyrics?.lines?.length) return -1;
    if (!lyrics.synced) return 0;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (progress + 0.25 + offsetSec >= lyrics.lines[i].time) idx = i;
      else break;
    }
    return idx;
  }, [lyrics, progress, offsetSec]);

  useEffect(() => {
    if (open && mode === "lyrics" && activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeIdx, mode, open]);

  return (
    <aside
      aria-label={mode === "queue" ? "Continue Playing" : "Lyrics"}
      aria-hidden={!open}
      className={`relative hidden h-full shrink-0 overflow-hidden border-l bg-[#161618] transition-[width,border-color] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] lg:flex ${
        open
          ? "w-[316px] border-[var(--sep)]"
          : "pointer-events-none w-0 border-transparent"
      }`}
    >
      <div
        className={`relative flex h-full w-[316px] shrink-0 flex-col overflow-hidden transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          open ? "translate-x-0 opacity-100" : "translate-x-6 opacity-0"
        }`}
      >
        {mode === "lyrics" && song?.coverUrl && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumbUrl(song.coverUrl, 160)}
              alt=""
              aria-hidden
              className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-3xl saturate-150 transition-opacity duration-500"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{ background: "linear-gradient(to bottom, rgba(20,20,22,0.5), rgba(16,16,18,0.92))" }}
            />
          </>
        )}

        <div className="relative z-10 flex items-center justify-between border-b border-[var(--sep)] px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-[13px] font-bold text-label">
              {mode === "queue" ? t("player.upNext") : t("player.lyrics")}
            </h2>
            {mode === "queue" && song && (
              <p className="t-caption-2 truncate text-label-3">From {song.album !== "Unknown Album" ? song.album : "Library"}</p>
            )}
          </div>
          <div className="flex items-center gap-1">
            {mode === "lyrics" && song && (
              <>
                <button
                  type="button"
                  onClick={() => adjustOffset(-0.5)}
                  tabIndex={open ? 0 : -1}
                  title="Lyrics -0.5s"
                  className="press rounded-full px-1.5 py-1 text-[10.5px] font-semibold tabular text-label-2 hover:bg-white/10 hover:text-label"
                >
                  -0.5s
                </button>
                {offsetSec !== 0 && (
                  <button
                    type="button"
                    onClick={() => adjustOffset(0)}
                    tabIndex={open ? 0 : -1}
                    title="Reset lyrics offset"
                    className="press rounded-full bg-white/10 px-1.5 py-0.5 text-[10.5px] font-semibold tabular text-[var(--tint-text)]"
                  >
                    {offsetSec > 0 ? `+${offsetSec.toFixed(1)}s` : `${offsetSec.toFixed(1)}s`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => adjustOffset(0.5)}
                  tabIndex={open ? 0 : -1}
                  title="Lyrics +0.5s"
                  className="press rounded-full px-1.5 py-1 text-[10.5px] font-semibold tabular text-label-2 hover:bg-white/10 hover:text-label"
                >
                  +0.5s
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setRefreshNonce((n) => n + 1)}
                  tabIndex={open ? 0 : -1}
                  aria-label="Re-fetch lyrics"
                  title="Re-fetch lyrics"
                  className="press grid size-7 place-items-center rounded-full text-[13px] text-label-2 hover:bg-white/10 hover:text-label disabled:opacity-40"
                >
                  <span className={loading ? "animate-spin" : ""}>↻</span>
                </button>
                <button
                  onClick={onOpenFullscreen}
                  tabIndex={open ? 0 : -1}
                  title="Open Fullscreen"
                  className="press rounded-full px-2 py-1 text-[11px] font-semibold text-label-2 hover:bg-white/10 hover:text-label"
                >
                  Fullscreen
                </button>
              </>
            )}
            <button
              onClick={onClose}
              tabIndex={open ? 0 : -1}
              aria-label="Close panel"
              className="press grid size-7 place-items-center rounded-full text-label-3 hover:bg-white/10 hover:text-label"
            >
              ✕
            </button>
          </div>
        </div>

        <div
          key={mode}
          className="relative z-10 flex min-h-0 flex-1 flex-col"
          style={{ animation: "oto-tab-fade 220ms cubic-bezier(0.32, 0.72, 0, 1) both" }}
        >
          {mode === "queue" ? (
            <div className="flex-1 overflow-y-auto scrollbar-thin px-2 py-2 pb-24">
              {upNext.length === 0 ? (
                <div className="flex h-full items-center justify-center px-6 text-center">
                  <p className="t-footnote text-label-3">Play a song to see what is up next.</p>
                </div>
              ) : (
                <SortableQueueList
                  items={upNext}
                  variant="drawer"
                  onSelect={onSelectUpNext}
                  onReorder={onReorderQueue}
                  onRemove={onRemoveFromQueue}
                />
              )}
            </div>
          ) : (
            <div className="no-scrollbar flex-1 overflow-y-auto px-5 py-6 pb-24">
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
                        tabIndex={open ? 0 : -1}
                        onClick={() => {
                          if (lyrics.synced) onSeek(Math.max(0, line.time - offsetSec));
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
        </div>
      </div>
    </aside>
  );
}
