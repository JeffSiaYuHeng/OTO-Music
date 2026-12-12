"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Song } from "../types";
import { api, fmtTime, getAccessKey, thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { useOffline } from "@/lib/offline";
import { usePlaybackClock } from "@/lib/playback-clock";
import type { DeviceInfo } from "@/lib/use-active-device";
import DevicePicker from "./DevicePicker";
import type { RepeatMode, SleepTimerState } from "./PlayBar";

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

interface FullscreenPlayerProps {
  song: Song;
  upNext: Song[];
  playing: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  sleepTimer: SleepTimerState;
  sleepRemainingSec: number | null;
  devices: DeviceInfo[];
  activeId: string | null;
  deviceId: string;
  onTransferDevice: (id: string) => void;
  progress?: number;
  duration?: number;
  volume?: number;
  playlists?: Record<string, string[]>;
  onAddToPlaylist?: (name: string, song: Song) => void;
  onClose: () => void;
  onTogglePlay: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSetSleepTimer: (timer: SleepTimerState) => void;
  onNext: () => void;
  onPrev: () => void;
  onSeek: (seconds: number) => void;
  onVolume: (v: number) => void;
  onSelectUpNext: (offset: number) => void;
  onMoveQueueItem?: (offset: number, direction: -1 | 1) => void;
  onRemoveFromQueue?: (offset: number) => void;
  onGoToArtist?: (song: Song) => void;
  onGoToAlbum?: (song: Song) => void;
  starred?: boolean;
  onToggleStar?: () => void;
}

export default function FullscreenPlayer({
  song,
  upNext,
  playing,
  shuffle,
  repeat,
  sleepTimer,
  sleepRemainingSec,
  devices,
  activeId,
  deviceId,
  onTransferDevice,
  progress: progressProp,
  duration: durationProp,
  volume: volumeProp,
  playlists: playlistsProp,
  onAddToPlaylist,
  onClose,
  onTogglePlay,
  onToggleShuffle,
  onCycleRepeat,
  onSetSleepTimer,
  onNext,
  onPrev,
  onSeek,
  onVolume,
  onSelectUpNext,
  onMoveQueueItem,
  onRemoveFromQueue,
  onGoToArtist,
  onGoToAlbum,
  starred: starredProp,
  onToggleStar,
}: FullscreenPlayerProps) {
  const { t } = useLanguage();
  const { pinnedIds, cachedIds, downloadingIds, togglePinSong } = useOffline();
  const clock = usePlaybackClock();
  const progress = progressProp ?? clock.progress;
  const duration = durationProp ?? (clock.duration || song.duration || 0);
  const volume = volumeProp ?? clock.volume;
  const [rightTab, setRightTab] = useState<"lyrics" | "queue">("lyrics");
  const [mobileMode, setMobileMode] = useState<"artwork" | "lyrics" | "queue">("artwork");
  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loadingLyrics, setLoadingLyrics] = useState(true);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const scrubbingRef = useRef(false);
  const scrubTimeRef = useRef<number | null>(null);
  const volumeDraggingRef = useRef(false);
  const [volumeDragging, setVolumeDragging] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const volumePillRef = useRef<HTMLDivElement | null>(null);
  const [closing, setClosing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showCredits, setShowCredits] = useState(false);
  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [showSleepPicker, setShowSleepPicker] = useState(false);
  const [localPlaylists, setLocalPlaylists] = useState<Record<string, string[]>>({});
  const playlists = playlistsProp ?? localPlaylists;
  const [localStarred, setLocalStarred] = useState(false);
  const starred = starredProp ?? localStarred;
  const toggleStar = () => {
    if (onToggleStar) {
      onToggleStar();
      notify(!starred ? "Added to Favourite Songs" : "Removed from Favourite Songs");
    } else {
      setLocalStarred((v) => !v);
      notify(!starred ? "Favorited" : "Removed favorite");
    }
  };
  const [menuNotice, setMenuNotice] = useState<string | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const mobileActiveLineRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const mobileSheetRef = useRef<HTMLDivElement | null>(null);
  const [entered, setEntered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dismissingByDrag, setDismissingByDrag] = useState(false);
  const suppressHandleClickRef = useRef(false);
  const dragRef = useRef<{
    active: boolean;
    locked: boolean;
    fromHandle: boolean;
    startX: number;
    startY: number;
    startTime: number;
    lastDy: number;
    scrollableEl: HTMLElement | null;
  }>({
    active: false,
    locked: false,
    fromHandle: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastDy: 0,
    scrollableEl: null,
  });

  useEffect(() => {
    const t = setTimeout(() => setEntered(true), 360);
    return () => clearTimeout(t);
  }, []);

  // Collapse the top-right volume bar back to its icon when clicking outside
  useEffect(() => {
    if (!volumeOpen) return;
    const onPointerDownOutside = (e: PointerEvent) => {
      if (volumeDraggingRef.current) return;
      if (volumePillRef.current && !volumePillRef.current.contains(e.target as Node)) {
        setVolumeOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDownOutside);
    return () => window.removeEventListener("pointerdown", onPointerDownOutside);
  }, [volumeOpen]);

  const requestClose = useCallback(() => {
    if (closing) return;
    setMenuOpen(false);
    setClosing(true);
    setTimeout(() => onClose(), 230);
  }, [closing, onClose]);

  const notify = (msg: string) => {
    setMenuNotice(msg);
    setTimeout(() => setMenuNotice((cur) => (cur === msg ? null : cur)), 2000);
  };

  const openPlaylistPicker = async () => {
    setShowSleepPicker(false);
    setShowPlaylistPicker((v) => !v);
    if (playlistsProp) return;
    try {
      const data = await api<Record<string, string[]>>("/api/playlists");
      setLocalPlaylists(data);
    } catch {
      // ignore
    }
  };

  const addToPlaylist = async (name: string) => {
    const existing = playlists[name] || [];
    if (existing.includes(song.id)) {
      notify(`Already in ${name}`);
      return;
    }
    if (onAddToPlaylist) {
      onAddToPlaylist(name, song);
      notify(`Added to ${name}`);
      setShowPlaylistPicker(false);
      setMenuOpen(false);
      return;
    }
    const nextMap = { ...playlists, [name]: [...existing, song.id] };
    setLocalPlaylists(nextMap);
    try {
      await api<Record<string, string[]>>("/api/playlists", {
        method: "PUT",
        body: JSON.stringify(nextMap),
      });
      notify(`Added to ${name}`);
      setShowPlaylistPicker(false);
      setMenuOpen(false);
    } catch {
      notify("Could not save playlist");
    }
  };

  const handleShare = async () => {
    const text = `${song.title} — ${song.artist}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: song.title, text, url: window.location.href });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        notify("Copied song info");
      }
    } catch {
      // cancelled
    }
    setMenuOpen(false);
  };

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
      duration: String(Math.round(song.duration || 0)),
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
        if (!cancelled) setLoadingLyrics(false);
      });
    return () => {
      cancelled = true;
    };
  }, [song.id, song.title, song.artist, song.album, song.duration]);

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

  useEffect(() => {
    scrubbingRef.current = false;
    scrubTimeRef.current = null;
    setScrubbing(false);
    setScrubTime(null);
  }, [song.id]);

  const effectiveDuration =
    (Number.isFinite(duration) && duration > 0 ? duration : 0) ||
    (Number.isFinite(song.duration) && song.duration > 0 ? song.duration : 0);
  const displayProgress = scrubTime !== null ? scrubTime : progress;
  const pct = effectiveDuration ? Math.min(100, Math.max(0, (displayProgress / effectiveDuration) * 100)) : 0;

  function calcSeekTime(clientX: number, el: HTMLElement): number | null {
    if (!effectiveDuration || !Number.isFinite(effectiveDuration)) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return null;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return ratio * effectiveDuration;
  }

  function startScrub(e: React.PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    const t = calcSeekTime(e.clientX, e.currentTarget);
    if (t === null) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    scrubbingRef.current = true;
    scrubTimeRef.current = t;
    setScrubbing(true);
    setScrubTime(t);
  }

  function moveScrub(e: React.PointerEvent<HTMLDivElement>) {
    if (!scrubbingRef.current) return;
    e.stopPropagation();
    const t = calcSeekTime(e.clientX, e.currentTarget);
    if (t === null) return;
    scrubTimeRef.current = t;
    setScrubTime(t);
  }

  function endScrub(e: React.PointerEvent<HTMLDivElement>, commit: boolean, useEventCoords = true) {
    if (!scrubbingRef.current) return;
    e.stopPropagation();
    const hasCoords = useEventCoords && (e.clientX !== 0 || e.clientY !== 0);
    const t = (hasCoords ? calcSeekTime(e.clientX, e.currentTarget) : null) ?? scrubTimeRef.current;
    scrubbingRef.current = false;
    scrubTimeRef.current = null;
    setScrubbing(false);
    setScrubTime(null);
    if (commit && t !== null) {
      onSeek(t);
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  }

  const finishDrag = useCallback(() => {
    const d = dragRef.current;
    if (!d.active) return;
    const wasLocked = d.locked;
    const dy = d.lastDy;
    const elapsed = Math.max(1, Date.now() - d.startTime);
    const velocity = dy / elapsed;

    d.active = false;
    d.locked = false;
    d.scrollableEl = null;

    if (!wasLocked) {
      setIsDragging(false);
      if (dialogRef.current) dialogRef.current.style.transform = "";
      return;
    }

    suppressHandleClickRef.current = true;
    setTimeout(() => {
      suppressHandleClickRef.current = false;
    }, 80);

    const dismissThreshold = Math.min(120, Math.round(window.innerHeight * 0.18));
    if (dy > dismissThreshold || (dy > 42 && velocity > 0.45)) {
      setMenuOpen(false);
      setIsDragging(false);
      setDismissingByDrag(true);
      if (dialogRef.current) {
        dialogRef.current.style.transform = `translate3d(0, ${window.innerHeight}px, 0)`;
      }
      setTimeout(() => onClose(), 220);
    } else {
      setIsDragging(false);
      if (dialogRef.current) dialogRef.current.style.transform = "";
    }
  }, [onClose]);

  useEffect(() => {
    const sheet = mobileSheetRef.current;
    if (!sheet) return;

    const findScrollableParent = (node: HTMLElement | null): HTMLElement | null => {
      let cur = node;
      while (cur && cur !== sheet) {
        const style = window.getComputedStyle(cur);
        if (
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          cur.scrollHeight > cur.clientHeight + 2
        ) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || closing || dismissingByDrag) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Never intercept sliders or text inputs
      if (target.closest('[role="slider"], input, select, textarea, [data-no-sheet-drag="true"]')) return;

      const fromHandle = Boolean(target.closest('[data-drag-handle="true"]'));
      const scrollableEl = fromHandle ? null : findScrollableParent(target);
      // If inside a scrolled list that is not at the very top, let normal scrolling happen
      if (scrollableEl && scrollableEl.scrollTop > 2) return;

      const touch = e.touches[0];
      dragRef.current = {
        active: true,
        locked: false,
        fromHandle,
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        lastDy: 0,
        scrollableEl,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const d = dragRef.current;
      if (!d.active || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - d.startX;
      const dy = touch.clientY - d.startY;

      if (!d.locked) {
        if (dy < -6) {
          // Swiping upward: abort dismiss drag so inner scrolling works normally
          d.active = false;
          return;
        }
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          // Horizontal gesture: abort dismiss drag
          d.active = false;
          return;
        }
        if (dy > 8 && dy > Math.abs(dx) * 1.15) {
          if (d.scrollableEl && d.scrollableEl.scrollTop > 2) {
            d.active = false;
            return;
          }
          d.locked = true;
          setIsDragging(true);
        } else {
          return;
        }
      }

      if (d.locked) {
        e.preventDefault();
        const clamped = Math.max(0, dy);
        d.lastDy = clamped;
        if (dialogRef.current) {
          dialogRef.current.style.transform = `translate3d(0, ${clamped}px, 0)`;
        }
      }
    };

    const onTouchEnd = () => finishDrag();

    sheet.addEventListener("touchstart", onTouchStart, { passive: true });
    sheet.addEventListener("touchmove", onTouchMove, { passive: false });
    sheet.addEventListener("touchend", onTouchEnd, { passive: true });
    sheet.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      sheet.removeEventListener("touchstart", onTouchStart);
      sheet.removeEventListener("touchmove", onTouchMove);
      sheet.removeEventListener("touchend", onTouchEnd);
      sheet.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [closing, dismissingByDrag, finishDrag]);

  // Also support mouse pointer drag on the top handle bar (useful on narrow desktop/emulation)
  const onHandlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "touch" || closing || dismissingByDrag) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      locked: false,
      fromHandle: true,
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
      lastDy: 0,
      scrollableEl: null,
    };
  };

  const onHandlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "touch") return;
    const d = dragRef.current;
    if (!d.active) return;
    const dy = e.clientY - d.startY;
    if (!d.locked && dy > 6) {
      d.locked = true;
      setIsDragging(true);
    }
    if (d.locked) {
      const clamped = Math.max(0, dy);
      d.lastDy = clamped;
      if (dialogRef.current) {
        dialogRef.current.style.transform = `translate3d(0, ${clamped}px, 0)`;
      }
    }
  };

  const onHandlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === "touch") return;
    finishDrag();
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Fullscreen player: ${song.title}`}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#12100f] text-white"
      style={{
        animation: closing
          ? "oto-fs-out 230ms var(--ease-standard) forwards"
          : entered || isDragging || dismissingByDrag
            ? "none"
            : "oto-fs-in 320ms var(--ease-enter) both",
        transition: isDragging
          ? "none"
          : dismissingByDrag
            ? "transform 220ms cubic-bezier(0.32, 0.72, 0, 1), border-radius 220ms ease"
            : entered
              ? "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), border-radius 280ms ease"
              : undefined,
        borderRadius: isDragging || dismissingByDrag ? "24px 24px 0 0" : undefined,
        overscrollBehavior: "contain",
        willChange: isDragging || dismissingByDrag ? "transform" : undefined,
      }}
    >
      {/* Living Multi-Layer Ambient Color Mesh — 1/3 resolution GPU-upscaled texture (95% less fragment fill-rate) */}
      {song.coverUrl ? (
        <div key={song.id} className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbUrl(song.coverUrl, 160)}
            alt=""
            aria-hidden
            decoding="async"
            className="absolute left-1/3 top-1/3 h-1/3 w-1/3 object-cover opacity-90 blur-[26px] saturate-[2.05] brightness-[0.68] will-change-transform"
            style={{
              animation: "oto-ambient-drift-a 26s ease-in-out infinite alternate",
              animationPlayState: isDragging ? "paused" : "running",
            }}
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbUrl(song.coverUrl, 160)}
            alt=""
            aria-hidden
            decoding="async"
            className="absolute left-1/3 top-1/3 h-1/3 w-1/3 object-cover opacity-55 blur-[32px] saturate-[2.05] brightness-[0.58] will-change-transform"
            style={{
              animation: "oto-ambient-drift-b 32s ease-in-out infinite alternate",
              animationPlayState: isDragging ? "paused" : "running",
            }}
          />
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
        ref={mobileSheetRef}
        className="relative z-10 flex min-h-0 flex-1 flex-col px-6 pb-6 md:hidden"
        style={{
          paddingTop: "calc(env(safe-area-inset-top) + 10px)",
          paddingBottom: "max(20px, env(safe-area-inset-bottom))",
        }}
      >
        {/* Top Drag Handle (pull down OR tap to dismiss) */}
        <button
          type="button"
          data-drag-handle="true"
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerUp}
          onPointerCancel={onHandlePointerUp}
          onClick={() => {
            if (!suppressHandleClickRef.current) requestClose();
          }}
          aria-label="Pull down or tap to close player"
          className="-mx-6 mb-2 flex w-[calc(100%+3rem)] shrink-0 touch-none cursor-grab items-center justify-center py-2.5 active:cursor-grabbing"
        >
          <span
            className="h-1.5 w-11 rounded-full transition-colors"
            style={{ backgroundColor: isDragging ? "rgba(255,255,255,0.65)" : "rgba(255,255,255,0.36)" }}
          />
        </button>

        {mobileMode === "artwork" ? (
          /* Mode A: Big Centered Artwork */
          <div
            key={`mob-art-${song.id}`}
            className="flex min-h-0 flex-1 flex-col justify-center"
            style={{ animation: "oto-track-swap 340ms cubic-bezier(0.32, 0.72, 0, 1) both" }}
          >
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
                <img src={thumbUrl(song.coverUrl, 320)} alt={`${song.album} cover`} decoding="async" className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center text-6xl text-white/40">♪</div>
              )}
            </div>

            <div className="mt-7 flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[20px] font-bold tracking-tight text-white">{song.title}</h2>
                {onGoToArtist && song.artist ? (
                  <button
                    type="button"
                    onClick={() => onGoToArtist(song)}
                    className="mt-0.5 block max-w-full truncate text-left text-[16px] text-white/70 transition-colors hover:text-white active:text-white"
                  >
                    {song.artist}
                  </button>
                ) : (
                  <p className="mt-0.5 truncate text-[16px] text-white/70">{song.artist}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    toggleStar();
                  }}
                  aria-label="Favorite"
                  className="press grid size-8 place-items-center rounded-full bg-white/12 text-white"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill={starred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPlaylistPicker(false);
                    setMenuOpen((v) => !v);
                  }}
                  aria-label="More options"
                  className="press grid size-8 place-items-center rounded-full bg-white/12 text-white"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="5" cy="12" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="19" cy="12" r="2" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        ) : mobileMode === "lyrics" ? (
          /* Mode B: Compact Header + Full Synced Lyrics */
          <div
            key="mob-lyrics"
            className="flex min-h-0 flex-1 flex-col"
            style={{ animation: "oto-tab-fade 280ms cubic-bezier(0.32, 0.72, 0, 1) both" }}
          >
            <div className="mb-4 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMode("artwork")}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                {song.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbUrl(song.coverUrl, 160)} alt="" decoding="async" className="size-12 shrink-0 rounded-[10px] object-cover shadow-md" />
                ) : (
                  <span className="grid size-12 shrink-0 place-items-center rounded-[10px] bg-white/10 text-white/60">♪</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-bold text-white">{song.title}</p>
                  <p className="truncate text-[13px] text-white/70">{song.artist}</p>
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    toggleStar();
                  }}
                  aria-label="Favorite"
                  className="press grid size-8 place-items-center rounded-full bg-white/12 text-white"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill={starred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPlaylistPicker(false);
                    setMenuOpen((v) => !v);
                  }}
                  aria-label="More options"
                  className="press grid size-8 place-items-center rounded-full bg-white/12 text-white"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="5" cy="12" r="2" />
                    <circle cx="12" cy="12" r="2" />
                    <circle cx="19" cy="12" r="2" />
                  </svg>
                </button>
              </div>
            </div>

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
                  {lyrics.synced && activeIdx === -1 && (
                    <div className="mb-3 flex items-center gap-2.5 py-1" aria-label="Intro">
                      <span
                        className="size-3 rounded-full bg-white"
                        style={{ animation: "oto-dot-pulse 3.2s ease-in-out infinite", animationDelay: "0ms" }}
                      />
                      <span
                        className="size-3 rounded-full bg-white"
                        style={{ animation: "oto-dot-pulse 3.2s ease-in-out infinite", animationDelay: "750ms" }}
                      />
                      <span
                        className="size-3 rounded-full bg-white"
                        style={{ animation: "oto-dot-pulse 3.2s ease-in-out infinite", animationDelay: "1500ms" }}
                      />
                    </div>
                  )}
                  {lyrics.lines.map((line, i) => {
                    const isActive = lyrics.synced ? i === activeIdx : true;
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={isActive && lyrics.synced ? mobileActiveLineRef : undefined}
                        onClick={() => {
                          if (lyrics.synced) onSeek(line.time);
                        }}
                        className={`block w-full select-none caret-transparent text-left font-bold leading-[1.3] outline-none transition-all duration-300 [-webkit-tap-highlight-color:transparent] focus:outline-none ${
                          isActive ? "text-[24px] text-white opacity-100" : "text-[21px] text-white/40"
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
          <div
            key="mob-queue"
            className="flex min-h-0 flex-1 flex-col"
            style={{ animation: "oto-tab-fade 280ms cubic-bezier(0.32, 0.72, 0, 1) both" }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-white/70">Playing Next</h3>
              <button onClick={() => setMobileMode("artwork")} className="text-xs font-semibold text-white/70">
                Done
              </button>
            </div>
            <div className="no-scrollbar flex-1 overflow-y-auto pb-4">
              {upNext.length === 0 ? (
                <p className="py-10 text-center text-sm text-white/55">Nothing queued up next.</p>
              ) : (
                <ul className="space-y-2" role="list">
                  {upNext.map((item, idx) => (
                    <li key={`${item.id}-${idx}`} className="flex items-center gap-2 rounded-xl bg-white/[0.08] p-2">
                      <button
                        onClick={() => onSelectUpNext(idx)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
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
                      </button>
                      {(onMoveQueueItem || onRemoveFromQueue) ? (
                        <div className="flex shrink-0 items-center gap-0.5">
                          {onMoveQueueItem && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => onMoveQueueItem(idx, -1)}
                                aria-label={`Move ${item.title} up`}
                                className="press grid size-7 place-items-center rounded-full text-white/70 hover:bg-white/12 hover:text-white disabled:opacity-25"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="18 15 12 9 6 15" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                disabled={idx === upNext.length - 1}
                                onClick={() => onMoveQueueItem(idx, 1)}
                                aria-label={`Move ${item.title} down`}
                                className="press grid size-7 place-items-center rounded-full text-white/70 hover:bg-white/12 hover:text-white disabled:opacity-25"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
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
                              className="press grid size-7 place-items-center rounded-full text-white/65 hover:bg-white/12 hover:text-[var(--danger)]"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="t-caption-2 tabular pr-1 text-white/55">{fmtTime(item.duration)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* Mobile Bottom Controls: Scrubber + Large Transport + Volume + Lyrics/Queue Toggles */}
        <div className="mt-4 shrink-0">
          <div
            role="slider"
            tabIndex={0}
            data-no-sheet-drag="true"
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(displayProgress)}
            onTouchStart={(e) => e.stopPropagation()}
            onPointerDown={startScrub}
            onPointerMove={moveScrub}
            onPointerUp={(e) => endScrub(e, true, true)}
            onPointerCancel={(e) => endScrub(e, true, false)}
            onLostPointerCapture={(e) => endScrub(e, true, false)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                onSeek(Math.min(effectiveDuration, displayProgress + 5));
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                onSeek(Math.max(0, displayProgress - 5));
              }
            }}
            className="-my-2.5 flex h-10 cursor-pointer select-none touch-none items-center"
          >
            <div className={`relative w-full overflow-hidden rounded-full bg-white/25 transition-all duration-150 ease-out ${scrubbing ? "h-[8px]" : "h-[5px]"}`}>
              <div
                className={`h-full w-full origin-left rounded-full bg-white/95 will-change-transform ${scrubbing ? "transition-none" : "transition-transform duration-150 ease-out"}`}
                style={{ transform: `scaleX(${pct / 100})` }}
              />
            </div>
          </div>
          <div className="t-caption-2 tabular mt-1 flex justify-between text-white/60">
            <span>{fmtTime(displayProgress)}</span>
            <span>-{fmtTime(Math.max(0, effectiveDuration - displayProgress))}</span>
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
              data-no-sheet-drag="true"
              aria-label="Volume"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(volume * 100)}
              onTouchStart={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                e.stopPropagation();
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                volumeDraggingRef.current = true;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width) onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
              }}
              onPointerMove={(e) => {
                if (!volumeDraggingRef.current) return;
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width) onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
              }}
              onPointerUp={() => { volumeDraggingRef.current = false; }}
              onPointerCancel={() => { volumeDraggingRef.current = false; }}
              onLostPointerCapture={() => { volumeDraggingRef.current = false; }}
              className="-my-3 flex h-8 flex-1 cursor-pointer select-none touch-none items-center"
            >
              <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/25">
                <div className="h-full rounded-full bg-white" style={{ width: `${Math.round(volume * 100)}%` }} />
              </div>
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
              onClick={onCycleRepeat}
              aria-label={repeat === "one" ? "Repeat One" : repeat === "all" ? "Repeat All" : "Repeat Off"}
              className={`press relative grid size-10 place-items-center rounded-full transition-colors ${
                repeat !== "off" ? "bg-white/20 text-[var(--tint-text)]" : "text-white/75"
              }`}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="17 1 21 5 17 9" />
                <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                <polyline points="7 23 3 19 7 15" />
                <path d="M21 13v2a4 4 0 0 1-4 4H3" />
              </svg>
              {repeat === "one" && (
                <span className="absolute right-1.5 top-1.5 grid size-3.5 place-items-center rounded-full bg-[var(--tint)] text-[8px] font-bold leading-none text-white">
                  1
                </span>
              )}
            </button>
            {devices.length > 0 && (
              <DevicePicker
                devices={devices}
                activeId={activeId}
                deviceId={deviceId}
                onTransfer={onTransferDevice}
                iconOnly
                align="center"
              />
            )}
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

      {/* iOS 26 Liquid Glass ••• Context Menu */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/20 md:hidden"
          onClick={() => setMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="oto-glass absolute right-5 top-24 w-[264px] overflow-hidden rounded-[22px] text-white"
            style={{
              transformOrigin: "top right",
              animation: "oto-menu-in 260ms cubic-bezier(0.32, 0.72, 0, 1) both",
            }}
          >
            {/* Top 3-column Quick Action Bar */}
            <div className="grid grid-cols-3 divide-x divide-white/10 border-b border-white/12 py-2.5 text-center">
              <button
                type="button"
                onClick={() => void openPlaylistPicker()}
                className="press flex flex-col items-center gap-1 py-1 text-[11px] font-medium text-white/90"
              >
                <span className="grid size-7 place-items-center rounded-full bg-white/14">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                </span>
                <span>Add</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleStar();
                  setMenuOpen(false);
                }}
                className="press flex flex-col items-center gap-1 py-1 text-[11px] font-medium text-white/90"
              >
                <span className="grid size-7 place-items-center rounded-full bg-white/14">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill={starred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </span>
                <span>{starred ? "Starred" : "Favorite"}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShare()}
                className="press flex flex-col items-center gap-1 py-1 text-[11px] font-medium text-white/90"
              >
                <span className="grid size-7 place-items-center rounded-full bg-white/14">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                    <polyline points="16 6 12 2 8 6" />
                    <line x1="12" y1="2" x2="12" y2="15" />
                  </svg>
                </span>
                <span>Share</span>
              </button>
            </div>

            {/* Inline Playlist Picker */}
            {showPlaylistPicker && (
              <div className="max-h-40 overflow-y-auto border-b border-white/12 bg-white/[0.04] px-3 py-2">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/55">Choose Playlist</p>
                {Object.keys(playlists).filter((n) => n !== "Favourite Songs").length === 0 ? (
                  <p className="py-1 text-xs text-white/55">No playlists yet</p>
                ) : (
                  <div className="space-y-1">
                    {Object.keys(playlists)
                      .filter((n) => n !== "Favourite Songs")
                      .map((name) => (
                        <button
                          key={name}
                          type="button"
                          onClick={() => void addToPlaylist(name)}
                          className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[13px] font-medium text-white hover:bg-white/10"
                        >
                          <span className="truncate">{name}</span>
                          <span className="text-[11px] text-white/50">{playlists[name]?.length || 0}</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* Inline Sleep Timer Picker */}
            {showSleepPicker && (
              <div className="border-b border-white/12 bg-white/[0.04] px-3 py-2">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/55">Sleep Timer</p>
                <div className="grid grid-cols-2 gap-1">
                  {[
                    { label: "Off", active: sleepTimer.mode === "off", run: () => onSetSleepTimer({ mode: "off" }), msg: "Sleep timer off" },
                    { label: "End of track", active: sleepTimer.mode === "track", run: () => onSetSleepTimer({ mode: "track" }), msg: "Sleep after track" },
                    { label: "15 min", active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 15 * 60_000 }), msg: "Sleep in 15 min" },
                    { label: "30 min", active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 30 * 60_000 }), msg: "Sleep in 30 min" },
                    { label: "45 min", active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 45 * 60_000 }), msg: "Sleep in 45 min" },
                    { label: "60 min", active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 60 * 60_000 }), msg: "Sleep in 60 min" },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        opt.run();
                        notify(opt.msg);
                        setShowSleepPicker(false);
                        setMenuOpen(false);
                      }}
                      className={`rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium transition-colors ${
                        opt.active ? "bg-white/20 text-white" : "text-white/80 hover:bg-white/10"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Menu List Items */}
            <div className="divide-y divide-white/10 py-1 text-[14px]">
              <button
                type="button"
                onClick={() => void openPlaylistPicker()}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                  <line x1="8" y1="6" x2="21" y2="6" />
                  <line x1="8" y1="12" x2="21" y2="12" />
                  <line x1="8" y1="18" x2="15" y2="18" />
                  <line x1="3" y1="18" x2="5" y2="18" />
                </svg>
                <span>{t("track.addToPlaylist")}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await togglePinSong(song);
                  if (res === "pinned") notify(t("offline.toastPinned", { title: song.title }));
                  else if (res === "removed") notify(t("offline.toastRemoved", { title: song.title }));
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <span className="flex items-center gap-3">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7.5v7" />
                    <polyline points="9 12 12 15 15 12" />
                  </svg>
                  <span>
                    {downloadingIds.has(song.id)
                      ? t("offline.downloading")
                      : pinnedIds.has(song.id)
                        ? t("offline.unpinSong")
                        : t("offline.pinSong")}
                  </span>
                </span>
                {cachedIds.has(song.id) && (
                  <span className="text-xs font-semibold text-[var(--success)]">✓</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPlaylistPicker(false);
                  setShowSleepPicker((v) => !v);
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <span className="flex items-center gap-3">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                  </svg>
                  <span>{t("player.sleepTimer")}</span>
                </span>
                {sleepTimer.mode !== "off" && (
                  <span className="tabular text-xs font-semibold text-[var(--tint-text)]">
                    {sleepTimer.mode === "track" ? "End of track" : sleepRemainingSec !== null ? fmtTime(sleepRemainingSec) : "On"}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setMobileMode("queue");
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
                <span>{t("player.upNext")}</span>
              </button>
              {onGoToArtist && song.artist && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onGoToArtist(song);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/10"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                      <circle cx="12" cy="8" r="4" />
                      <path d="M5 20a7 7 0 0 1 14 0" />
                    </svg>
                    <span className="truncate">{t("track.goToArtist")}</span>
                  </span>
                  <span className="max-w-[44%] shrink-0 truncate text-xs text-white/50">
                    {song.artist} ›
                  </span>
                </button>
              )}
              {onGoToAlbum && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onGoToAlbum(song);
                  }}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/10"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                    <span className="truncate">{t("track.goToAlbum")}</span>
                  </span>
                  <span className="max-w-[44%] shrink-0 truncate text-xs text-white/50">
                    {song.album && song.album !== "Unknown Album" ? song.album : song.artist} ›
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setShowCredits(true);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                  <circle cx="12" cy="12" r="9" />
                  <line x1="12" y1="10" x2="12" y2="16" />
                  <circle cx="12" cy="7.2" r="0.8" fill="currentColor" />
                </svg>
                <span>{t("track.viewCredits")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (navigator.clipboard) {
                    void navigator.clipboard.writeText(`${song.title} — ${song.artist}`);
                    notify("Copied song info");
                  }
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-white/10"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                <span>Copy Song Info</span>
              </button>
              <button
                type="button"
                onClick={requestClose}
                className="flex w-full items-center gap-3 px-4 py-3 text-left text-white/80 hover:bg-white/10"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
                <span>Close Player</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Credits Sheet */}
      {showCredits && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-6"
          onClick={() => setShowCredits(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="oto-glass w-full max-w-[340px] rounded-[24px] p-5 text-white"
            style={{ animation: "oto-menu-in 260ms cubic-bezier(0.32, 0.72, 0, 1) both" }}
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[17px] font-bold">{t("track.viewCredits")}</h3>
              <button
                type="button"
                onClick={() => setShowCredits(false)}
                className="grid size-7 place-items-center rounded-full bg-white/12 text-xs text-white/80"
              >
                ✕
              </button>
            </div>
            <dl className="space-y-2.5 text-[13px]">
              <div className="flex justify-between gap-4">
                <dt className="text-white/55">{t("track.sortTitle")}</dt>
                <dd className="select-text truncate font-medium text-right">{song.title}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-white/55">{t("track.sortArtist")}</dt>
                <dd className="min-w-0 truncate text-right font-medium">
                  {onGoToArtist && song.artist ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCredits(false);
                        onGoToArtist(song);
                      }}
                      className="inline-flex max-w-full items-center gap-1 truncate text-[var(--tint-text)] hover:underline"
                    >
                      <span className="truncate">{song.artist}</span>
                      <span aria-hidden>›</span>
                    </button>
                  ) : (
                    song.artist
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-white/55">{t("track.sortAlbum")}</dt>
                <dd className="min-w-0 truncate text-right font-medium">
                  {onGoToAlbum ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowCredits(false);
                        onGoToAlbum(song);
                      }}
                      className="inline-flex max-w-full items-center gap-1 truncate text-[var(--tint-text)] hover:underline"
                    >
                      <span className="truncate">{song.album || "Unknown Album"}</span>
                      <span aria-hidden>›</span>
                    </button>
                  ) : (
                    song.album || "Unknown Album"
                  )}
                </dd>
              </div>
              {song.year ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-white/55">Year</dt>
                  <dd className="font-medium">{song.year}</dd>
                </div>
              ) : null}
              {song.genre ? (
                <div className="flex justify-between gap-4">
                  <dt className="text-white/55">Genre</dt>
                  <dd className="truncate font-medium text-right">{song.genre}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-4">
                <dt className="text-white/55">Duration</dt>
                <dd className="tabular font-medium">{fmtTime(song.duration)}</dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      {/* Subtle Action Feedback Pill */}
      {menuNotice && (
        <div
          className="oto-glass pointer-events-none fixed left-1/2 top-14 z-50 -translate-x-1/2 rounded-full px-4 py-1.5 text-[12px] font-semibold text-white"
          style={{ animation: "oto-menu-in 220ms cubic-bezier(0.32, 0.72, 0, 1) both" }}
        >
          {menuNotice}
        </div>
      )}

      {/* ==================== DESKTOP LAYOUT (>= 768px) ==================== */}
      <div className="relative z-10 hidden items-center justify-end px-6 pt-5 md:flex">
        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/25 p-1 backdrop-blur-2xl">
          <button
            onClick={requestClose}
            aria-label="Close fullscreen"
            title="Close (Esc)"
            className="press grid size-8 place-items-center rounded-full text-white/85 transition-all duration-200 ease-out hover:scale-105 hover:bg-white/20 hover:text-white active:scale-95"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>

      <div className="relative z-10 mx-auto hidden min-h-0 w-full max-w-[1220px] flex-1 flex-row items-center gap-16 px-14 py-6 md:flex">
        <div key={`desk-art-${song.id}`} className="flex w-full max-w-[360px] shrink-0 flex-col" style={{ animation: "oto-track-swap 340ms cubic-bezier(0.32, 0.72, 0, 1) both" }}>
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

          <div className="mt-6 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[20px] font-bold tracking-tight text-white">{song.title}</h2>
              <p className="mt-0.5 flex items-center gap-1 truncate text-[15px] text-white/70">
                {onGoToArtist && song.artist ? (
                  <button
                    type="button"
                    onClick={() => onGoToArtist(song)}
                    className="truncate transition-colors hover:text-white hover:underline"
                  >
                    {song.artist}
                  </button>
                ) : (
                  <span className="truncate">{song.artist}</span>
                )}
                {song.album && song.album !== "Unknown Album" ? (
                  <>
                    <span className="shrink-0 text-white/45">—</span>
                    {onGoToAlbum ? (
                      <button
                        type="button"
                        onClick={() => onGoToAlbum(song)}
                        className="truncate transition-colors hover:text-white hover:underline"
                      >
                        {song.album}
                      </button>
                    ) : (
                      <span className="truncate">{song.album}</span>
                    )}
                  </>
                ) : null}
              </p>
            </div>
            <button
              type="button"
              onClick={toggleStar}
              aria-label={starred ? "Remove from Favourite Songs" : "Add to Favourite Songs"}
              title={starred ? "Favourited" : "Favourite"}
              className={`press grid size-9 shrink-0 place-items-center rounded-full transition-colors ${
                starred ? "bg-white/20 text-[var(--tint-text)]" : "bg-white/10 text-white/80 hover:bg-white/15 hover:text-white"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill={starred ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            </button>
          </div>

          <div className="mt-5">
            <div
              role="slider"
              tabIndex={0}
              data-no-sheet-drag="true"
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={Math.round(effectiveDuration)}
              aria-valuenow={Math.round(displayProgress)}
              onPointerDown={startScrub}
              onPointerMove={moveScrub}
              onPointerUp={(e) => endScrub(e, true, true)}
              onPointerCancel={(e) => endScrub(e, true, false)}
              onLostPointerCapture={(e) => endScrub(e, true, false)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  onSeek(Math.min(effectiveDuration, displayProgress + 5));
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  onSeek(Math.max(0, displayProgress - 5));
                }
              }}
              className="group -my-1.5 flex h-7 cursor-pointer select-none touch-none items-center"
            >
              <div className={`w-full overflow-hidden rounded-full bg-white/25 transition-all duration-150 ease-out ${scrubbing ? "h-[8px]" : "h-[5px] group-hover:h-[7px]"}`}>
                <div
                  className={`h-full w-full origin-left rounded-full bg-white/95 will-change-transform ${scrubbing ? "transition-none" : "transition-transform duration-150 ease-out"}`}
                  style={{ transform: `scaleX(${pct / 100})` }}
                />
              </div>
            </div>
            <div className="t-caption-2 tabular mt-0.5 flex justify-between text-white/60">
              <span>{fmtTime(displayProgress)}</span>
              <span>-{fmtTime(Math.max(0, effectiveDuration - displayProgress))}</span>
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
              onClick={onCycleRepeat}
              aria-label={repeat === "one" ? "Repeat One" : repeat === "all" ? "Repeat All" : "Repeat Off"}
              title={repeat === "one" ? "Repeat One" : repeat === "all" ? "Repeat All" : "Repeat Off"}
              className={`press relative grid size-9 place-items-center rounded-full hover:bg-white/10 ${
                repeat !== "off" ? "text-[var(--tint-text)]" : "text-white/55 hover:text-white"
              }`}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="17 1 21 5 17 9" />
                <path d="M3 11V9a4 4 0 0 1 4-4h14" />
                <polyline points="7 23 3 19 7 15" />
                <path d="M21 13v2a4 4 0 0 1-4 4H3" />
              </svg>
              {repeat === "one" && (
                <span className="absolute right-1 top-1 grid size-3.5 place-items-center rounded-full bg-[var(--tint)] text-[8px] font-bold leading-none text-white">
                  1
                </span>
              )}
            </button>
          </div>
        </div>

        <div key={rightTab} className="flex min-h-0 w-full flex-1 flex-col self-stretch overflow-hidden" style={{ animation: "oto-tab-fade 280ms cubic-bezier(0.32, 0.72, 0, 1) both" }}>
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
                    <div className="mb-3 flex items-center gap-2.5 py-1" aria-label="Intro">
                      <span
                        className="size-3 rounded-full bg-white"
                        style={{ animation: "oto-dot-pulse 3.2s ease-in-out infinite", animationDelay: "0ms" }}
                      />
                      <span
                        className="size-3 rounded-full bg-white"
                        style={{ animation: "oto-dot-pulse 3.2s ease-in-out infinite", animationDelay: "750ms" }}
                      />
                      <span
                        className="size-3 rounded-full bg-white"
                        style={{ animation: "oto-dot-pulse 3.2s ease-in-out infinite", animationDelay: "1500ms" }}
                      />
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
                        className={`block w-full origin-left select-none caret-transparent text-left font-bold leading-[1.28] tracking-tight outline-none transition-all duration-300 [-webkit-tap-highlight-color:transparent] focus:outline-none ${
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
                  <p className="text-xl font-semibold text-white/60">{t("player.noLyrics")}</p>
                  <p className="mt-2 text-sm text-white/40">Searched LRCLIB &amp; NetEase for “{song.title}”</p>
                </div>
              )}
            </div>
          ) : (
            <div className="no-scrollbar flex-1 overflow-y-auto py-6">
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-white/60">{t("player.upNext")}</h3>
              {upNext.length === 0 ? (
                <p className="py-12 text-center text-sm text-white/55">Nothing queued up next.</p>
              ) : (
                <ul className="cascade space-y-2" role="list">
                  {upNext.map((item, idx) => (
                    <li
                      key={`${item.id}-${idx}`}
                      style={{ ["--i" as string]: Math.min(idx, 10) }}
                      className="group flex items-center gap-2 rounded-xl bg-white/[0.06] p-2 transition-colors hover:bg-white/[0.12]"
                    >
                      <button
                        onClick={() => onSelectUpNext(idx)}
                        className="flex min-w-0 flex-1 items-center gap-3 p-0.5 text-left"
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
                                className="press grid size-7 place-items-center rounded-full text-white/75 hover:bg-white/15 hover:text-white disabled:opacity-25"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="18 15 12 9 6 15" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                disabled={idx === upNext.length - 1}
                                onClick={() => onMoveQueueItem(idx, 1)}
                                aria-label={`Move ${item.title} down`}
                                className="press grid size-7 place-items-center rounded-full text-white/75 hover:bg-white/15 hover:text-white disabled:opacity-25"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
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
                              className="press grid size-7 place-items-center rounded-full text-white/70 hover:bg-white/15 hover:text-[var(--danger)]"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                                <line x1="18" y1="6" x2="6" y2="18" />
                                <line x1="6" y1="6" x2="18" y2="18" />
                              </svg>
                            </button>
                          )}
                        </div>
                      )}
                      <span className="t-caption-2 tabular pr-1 text-white/55">{fmtTime(item.duration)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="relative z-10 hidden items-center justify-end gap-2 px-6 pb-5 md:flex">
        <div
          ref={volumePillRef}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.05 : -0.05;
            onVolume(Math.min(1, Math.max(0, Number((volume + delta).toFixed(2)))));
          }}
          className="flex items-center rounded-full border border-white/15 bg-black/30 p-1 backdrop-blur-2xl"
        >
          {/* Smoothly expanding/collapsing volume bar (Icon -> Bar -> Icon) */}
          <div
            aria-hidden={!volumeOpen}
            className={`flex origin-right items-center gap-2 overflow-hidden transition-[width,opacity,transform,margin,padding] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              volumeOpen
                ? "mr-1.5 w-[148px] scale-x-100 pl-2.5 opacity-100"
                : "pointer-events-none mr-0 w-0 scale-x-90 pl-0 opacity-0"
            }`}
          >
            <span className="tabular w-7 shrink-0 text-right text-[11px] font-semibold text-white/75">
              {Math.round(volume * 100)}%
            </span>
            <div
              role="slider"
              tabIndex={volumeOpen ? 0 : -1}
              aria-label="Volume"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(volume * 100)}
              onPointerDown={(e) => {
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                volumeDraggingRef.current = true;
                setVolumeDragging(true);
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width) onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
              }}
              onPointerMove={(e) => {
                if (!volumeDraggingRef.current) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width) onVolume(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)));
              }}
              onPointerUp={() => { volumeDraggingRef.current = false; setVolumeDragging(false); }}
              onPointerCancel={() => { volumeDraggingRef.current = false; setVolumeDragging(false); }}
              onLostPointerCapture={() => { volumeDraggingRef.current = false; setVolumeDragging(false); }}
              className="group -my-2 flex h-8 w-24 shrink-0 cursor-pointer select-none touch-none items-center"
            >
              <div className={`w-full overflow-hidden rounded-full bg-white/25 transition-[height] duration-150 ease-out ${volumeDragging ? "h-[8px]" : "h-[5px] group-hover:h-[7px]"}`}>
                <div
                  className={`h-full w-full origin-left rounded-full bg-white will-change-transform ${volumeDragging ? "transition-none" : "transition-transform duration-150 ease-out"}`}
                  style={{ transform: `scaleX(${Math.min(1, Math.max(0, volume))})` }}
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setVolumeOpen((v) => !v)}
            aria-label={volumeOpen ? "Collapse volume bar" : "Open volume bar"}
            aria-expanded={volumeOpen}
            title={`Volume ${Math.round(volume * 100)}%`}
            className={`press grid size-8 shrink-0 place-items-center rounded-full transition-all duration-200 ease-out hover:scale-105 hover:bg-white/20 hover:text-white active:scale-95 ${
              volumeOpen ? "bg-white/15 text-white" : "text-white/85"
            }`}
          >
            {volume <= 0.001 ? (
              <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" />
                <line x1="22" y1="9" x2="16" y2="15" />
                <line x1="16" y1="9" x2="22" y2="15" />
              </svg>
            ) : volume < 0.5 ? (
              <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M11 5L6 9H2v6h4l5 4V5zm4.54 3.46a5 5 0 0 1 0 7.07l1.41 1.41a7 7 0 0 0 0-9.9l-1.41 1.42z" />
              </svg>
            ) : (
              <svg className="size-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M11 5L6 9H2v6h4l5 4V5zm4.54 3.46a5 5 0 0 1 0 7.07l1.41 1.41a7 7 0 0 0 0-9.9l-1.41 1.42zm2.83-2.83a9 9 0 0 1 0 12.73l1.41 1.41a11 11 0 0 0 0-15.56l-1.41 1.42z" />
              </svg>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1 rounded-full border border-white/15 bg-black/30 p-1 backdrop-blur-2xl">
          {devices.length > 1 && (
            <DevicePicker
              devices={devices}
              activeId={activeId}
              deviceId={deviceId}
              onTransfer={onTransferDevice}
            />
          )}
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
