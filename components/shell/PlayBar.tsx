"use client";

import { useEffect, useRef, useState } from "react";
import type { Song } from "../types";
import { fmtTime, getAccessKey, thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { setPlaybackClock } from "@/lib/playback-clock";
import { previewController } from "@/lib/preview-player";
import { offlineManager } from "@/lib/offline";
import type { DeviceInfo } from "@/lib/use-active-device";
import DevicePicker from "./DevicePicker";
import {
  registerHandlers,
  primeMediaSession,
  setMetadata,
  setPlaybackState,
  setPositionState,
} from "@/lib/media-session";

export type RightPanelMode = "none" | "lyrics" | "queue";
export type RepeatMode = "off" | "all" | "one";
export type SleepTimerState =
  | { mode: "off" }
  | { mode: "track" }
  | { mode: "until"; endsAt: number };

export interface ActiveDeviceControls {
  isPlayer: boolean;
  devices: DeviceInfo[];
  activeId: string | null;
  deviceId: string;
  transferTo: (id: string) => Promise<void>;
  claim: () => Promise<void>;
  refresh: () => Promise<void>;
}

interface PlayBarProps {
  queue: Song[];
  currentIndex: number;
  shuffle: boolean;
  repeat: RepeatMode;
  sleepTimer: SleepTimerState;
  sleepRemainingSec: number | null;
  activeDevice: ActiveDeviceControls;
  rightPanel: RightPanelMode;
  onToggleRightPanel: (panel: "lyrics" | "queue") => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSetSleepTimer: (timer: SleepTimerState) => void;
  onSleepTimerTriggered?: () => void;
  onIndexChange: (index: number) => void;
  onOpenFullscreen: () => void;
  onPlayingChange?: (playing: boolean) => void;
  onTimeUpdate?: (progress: number, duration: number, playing: boolean, volume: number) => void;
}

export default function PlayBar({
  queue,
  currentIndex,
  shuffle,
  repeat,
  sleepTimer,
  sleepRemainingSec,
  activeDevice,
  rightPanel,
  onToggleRightPanel,
  onToggleShuffle,
  onCycleRepeat,
  onSetSleepTimer,
  onSleepTimerTriggered,
  onIndexChange,
  onOpenFullscreen,
  onPlayingChange,
  onTimeUpdate,
}: PlayBarProps) {
  const { t } = useLanguage();
  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<0 | 1>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const volumeWrapRef = useRef<HTMLDivElement | null>(null);
  const sleepWrapRef = useRef<HTMLDivElement | null>(null);
  const preMuteVolumeRef = useRef(0.85);
  const crossfadeSecRef = useRef(3);
  const fadeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoCrossfadeIdRef = useRef<string | null>(null);
  const autoCrossfadeActiveRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [sleepOpen, setSleepOpen] = useState(false);
  const [barCollapsed, setBarCollapsed] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubHover, setScrubHover] = useState(false);
  const scrubbingRef = useRef(false);
  const scrubTargetRef = useRef<number | null>(null);
  const scrubActive = scrubbing || scrubHover;

  useEffect(() => {
    try {
      const savedVol = Number(window.localStorage.getItem("oto.volume"));
      if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
        setVolume(savedVol);
        if (savedVol > 0) preMuteVolumeRef.current = savedVol;
        if (audioRef.current) audioRef.current.volume = savedVol;
      }
      if (window.localStorage.getItem("oto.playbarCollapsed") === "1") {
        setBarCollapsed(true);
      }
      const savedCf = window.localStorage.getItem("oto.crossfadeSec");
      if (savedCf !== null) {
        const parsed = Number(savedCf);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 8) {
          crossfadeSecRef.current = parsed;
        }
      }
    } catch {
      // ignore
    }
    const onCrossfadeChange = (ev: Event) => {
      const val = Number((ev as CustomEvent<number>).detail);
      if (Number.isFinite(val) && val >= 0 && val <= 8) {
        crossfadeSecRef.current = val;
      }
    };
    window.addEventListener("oto:crossfade", onCrossfadeChange);
    return () => {
      window.removeEventListener("oto:crossfade", onCrossfadeChange);
      if (fadeTimerRef.current) {
        clearInterval(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
      clearStallTimer();
    };
  }, []);

  const stopOtherDeck = (keepDeck: HTMLAudioElement | null) => {
    if (fadeTimerRef.current) {
      clearInterval(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    for (const d of [deckARef.current, deckBRef.current]) {
      if (d && d !== keepDeck) {
        try {
          d.pause();
          d.volume = 0;
          d.removeAttribute("src");
          d.load();
        } catch {
          /* ignore */
        }
      }
    }
  };

  const applyVolume = (nextRaw: number) => {
    const clamped = Math.min(1, Math.max(0, nextRaw));
    if (clamped > 0.02) preMuteVolumeRef.current = clamped;
    setVolume(clamped);
    try {
      window.localStorage.setItem("oto.volume", String(clamped));
    } catch {
      // ignore
    }
    if (!isActiveRef.current) {
      sendControl("volume", { volume: clamped });
      return;
    }
    if (audioRef.current) audioRef.current.volume = clamped;
  };

  const toggleMute = () => {
    if (volume <= 0.005) {
      applyVolume(preMuteVolumeRef.current > 0.02 ? preMuteVolumeRef.current : 0.85);
    } else {
      preMuteVolumeRef.current = volume;
      applyVolume(0);
    }
  };

  const toggleBarCollapsed = (next?: boolean) => {
    setBarCollapsed((prev) => {
      const val = typeof next === "boolean" ? next : !prev;
      try {
        window.localStorage.setItem("oto.playbarCollapsed", val ? "1" : "0");
      } catch {
        // ignore
      }
      return val;
    });
  };

  /**
   * Only the active device produces audio. A second tab (or a phone acting as a
   * remote) shows the same transport but stays silent and forwards commands —
   * the Spotify Connect model.
   */
  const { isPlayer, devices, activeId, deviceId, transferTo, claim, refresh: refreshDevices } = activeDevice;
  const lastSeqRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const seekLockUntilRef = useRef(0);
  const pendingPlayRef = useRef<boolean | null>(null);
  const autoCachedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as { __otoIsRemote?: boolean }).__otoIsRemote = !isPlayer;
    }
    if (!isPlayer && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
  }, [isPlayer]);

  function sendControl(action: string, extra: Record<string, unknown> = {}) {
    const key = getAccessKey();
    void fetch("/api/player/control", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(key ? { "x-oto-key": key } : {}),
      },
      body: JSON.stringify({ action, deviceId, ...extra }),
    }).catch(() => {});
  }

  const song = currentIndex >= 0 ? queue[currentIndex] : undefined;

  /**
   * Remote control channel.
   *
   * The audio element is the only thing that can actually play, so the server
   * cannot act alone: it broadcasts a command and this client applies it. The
   * same path serves an MCP tool call, an automation, or a future remote UI.
   */
  useEffect(() => {
    if (typeof window === 'undefined' || !('EventSource' in window)) return;

    let closed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const applyNowPlayingToRemote = (np: {
      id: string;
      duration?: number;
      position?: number;
      playing?: boolean;
      volume?: number;
    } | null) => {
      if (!np || isActiveRef.current) return;
      if (np.id && np.id !== stateRef.current.song?.id) {
        window.dispatchEvent(new CustomEvent("oto:sync-id", { detail: np.id }));
      }
      if (typeof np.position === "number") setProgress(np.position);
      if (typeof np.duration === "number" && np.duration > 0) setDuration(np.duration);
      if (typeof np.playing === "boolean") setPlaying(np.playing);
      if (typeof np.volume === "number") setVolume(np.volume);
    };

    const connect = () => {
      if (closed || !navigator.onLine) return;
      const qs = lastSeqRef.current !== null ? `?since=${lastSeqRef.current}` : "";
      source = new EventSource(`/api/player/events${qs}`);

      source.onmessage = (event) => {
        let msg: {
          type?: string;
          seq?: number;
          nowPlaying?: {
            id: string;
            duration?: number;
            position?: number;
            playing?: boolean;
            volume?: number;
          } | null;
          command?: {
            type: string;
            id?: string;
            position?: number;
            volume?: number;
            to?: string;
            from?: string | null;
            nowPlaying?: {
              id: string;
              duration?: number;
              position?: number;
              playing?: boolean;
              volume?: number;
            } | null;
          };
        };
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (typeof msg.seq === "number") {
          lastSeqRef.current = msg.seq;
        }

        if (msg.type === "hello" || msg.type === "state") {
          applyNowPlayingToRemote(msg.nowPlaying ?? null);
          return;
        }

        const cmd = msg.command;
        if (!cmd) return;
        const audio = audioRef.current;

        if (cmd.type === "transfer") {
          void refreshDevices();
          if (cmd.from === deviceId && cmd.to !== deviceId) {
            audio?.pause();
          } else if (cmd.to === deviceId && cmd.nowPlaying) {
            pendingSeekRef.current = cmd.nowPlaying.position ?? 0;
            pendingPlayRef.current = Boolean(cmd.nowPlaying.playing);
            if (cmd.nowPlaying.id && cmd.nowPlaying.id !== stateRef.current.song?.id) {
              window.dispatchEvent(new CustomEvent("oto:play-id", { detail: cmd.nowPlaying.id }));
            } else if (audio) {
              if (typeof cmd.nowPlaying.position === "number") {
                audio.currentTime = cmd.nowPlaying.position;
                setProgress(cmd.nowPlaying.position);
              }
              if (cmd.nowPlaying.playing) {
                void audio.play().then(() => setPlaying(true)).catch(() => {});
              } else {
                audio.pause();
                setPlaying(false);
              }
            }
          }
          return;
        }

        if (!isActiveRef.current) return;

        switch (cmd.type) {
          case "play":
            if (cmd.id) {
              window.dispatchEvent(new CustomEvent("oto:play-id", { detail: cmd.id }));
            } else if (audio) {
              void audio.play().then(() => setPlaying(true)).catch(() => {});
            }
            break;
          case "pause":
            audio?.pause();
            setPlaying(false);
            break;
          case "toggle":
            toggleRef.current();
            break;
          case "next":
            stepRef.current(1);
            break;
          case "previous":
            stepRef.current(-1);
            break;
          case "seek":
            if (audio && typeof cmd.position === "number") {
              audio.currentTime = cmd.position;
              setProgress(cmd.position);
            }
            break;
          case "volume":
            if (audio && typeof cmd.volume === "number") {
              audio.volume = cmd.volume;
              setVolume(cmd.volume);
            }
            break;
          case "stop":
            if (audio) {
              audio.pause();
              audio.currentTime = 0;
              setProgress(0);
              setPlaying(false);
            }
            break;
        }
      };

      source.onerror = () => {
        source?.close();
        if (!closed && !retryTimer && navigator.onLine) {
          retryTimer = setTimeout(() => {
            retryTimer = null;
            connect();
          }, 2000);
        }
      };
    };

    const onOnline = () => {
      source?.close();
      connect();
    };
    window.addEventListener('online', onOnline);
    connect();
    return () => {
      closed = true;
      window.removeEventListener('online', onOnline);
      if (retryTimer) clearTimeout(retryTimer);
      source?.close();
    };
  }, [deviceId, refreshDevices]);

  /**
   * Report state back to the server so "what is playing" can be answered
   * without a DOM. Throttled to one update per 5s: the server only needs a
   * rough position, and this runs while audio plays.
   */
  const lastReport = useRef({ at: 0, position: -1, playing: false, id: "", volume: -1 });
  // Spotify-style Smart Cache: once user listens to a track for >12s online, cache it locally
  useEffect(() => {
    if (!song || !playing || progress < 12) return;
    if (autoCachedIdRef.current === song.id) return;
    autoCachedIdRef.current = song.id;
    void offlineManager.autoCacheOnListen(song);
  }, [song, playing, progress]);

  useEffect(() => {
    if (!song || !isPlayer || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    const now = Date.now();
    const stateChanged =
      lastReport.current.playing !== playing ||
      lastReport.current.id !== song.id ||
      Math.abs(lastReport.current.volume - volume) > 0.01;
    const moved = Math.abs(progress - lastReport.current.position) > 3;
    if (!stateChanged && !moved && now - lastReport.current.at < 5000) return;
    lastReport.current = { at: now, position: progress, playing, id: song.id, volume };

    // The state endpoint is a write, so it needs the access key; the browser
    // already holds it from `?key=` (see lib/client.ts).
    const key = getAccessKey();
    void fetch('/api/player/state', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(key ? { 'x-oto-key': key } : {}),
      },
      body: JSON.stringify({
        // Which device this state belongs to. The server ignores reports from
        // devices that are not the active player — otherwise the last tab to
        // open wins and the real player's position is lost.
        deviceId: typeof window !== 'undefined' ? localStorage.getItem('oto.deviceId') : undefined,
        id: song.id,
        title: song.title,
        artist: song.artist,
        album: song.album,
        duration: duration || song.duration || 0,
        coverUrl: song.coverUrl || undefined,
        position: Math.round(progress),
        playing,
        volume,
      }),
    }).catch(() => {
      /* reporting is best-effort; playback must not depend on it */
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id, playing, volume, isPlayer, Math.round(progress / 5)]);


  // Publish the track to the OS so the lock screen and headset controls show it.
  // The fields are destructured first: depending on the `song` object would
  // re-register the metadata on every render, because the queue hands down a
  // fresh object each time.
  const metaTitle = song?.title;
  const metaArtist = song?.artist;
  const metaAlbum = song?.album;
  const metaCover = song?.coverUrl;

  function publishMetadata(target?: Song) {
    const title = target?.title ?? metaTitle;
    if (!title) return;
    const artist = target?.artist ?? metaArtist ?? '';
    const albumRaw = target?.album ?? metaAlbum;
    let cover = target?.coverUrl ?? metaCover ?? undefined;
    if (cover && cover.startsWith('/api/media/')) {
      const key = getAccessKey();
      if (key && !/[?&]key=/.test(cover)) {
        cover = `${cover}${cover.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`;
      }
    }
    setMetadata({
      title,
      artist,
      album: albumRaw && albumRaw !== 'Unknown Album' ? albumRaw : undefined,
      artworkUrl: cover,
    });
  }

  useEffect(() => {
    if (!metaTitle) return;
    publishMetadata(song);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metaTitle, metaArtist, metaAlbum, metaCover]);

  // Keep the OS playback state in sync; this drives the lock-screen play/pause
  // icon and tells Android the tab is producing audio.
  useEffect(() => {
    setPlaybackState(playing ? "playing" : "paused");
  }, [playing]);

  // Report position so the lock-screen scrubber works. Throttled: the browser
  // recomputes the position from playbackRate, so one update per second is
  // plenty and avoids a state push on every timeupdate tick.
  const lastPositionPush = useRef(0);
  useEffect(() => {
    const now = Date.now();
    if (now - lastPositionPush.current < 1000) return;
    lastPositionPush.current = now;
    setPositionState(progress, duration);
  }, [progress, duration]);

  /**
   * Track change.
   *
   * Two things matter on iOS:
   *   - `play()` must not be called before the new source has loaded; on Safari
   *     that rejects and the track silently never starts.
   *   - the change must be a cross-fade, not a hard cut. A short fade out of the
   *     old track while the new one fades in is what makes "next" feel like
   *     Apple Music rather than a page reload.
   */
  const swappingTrackRef = useRef(false);
  const loadedSongIdRef = useRef<string | null>(null);
  const loadedSrcRef = useRef<string | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallRecoverCountRef = useRef(0);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearStallTimer = () => {
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  const hasBufferedAhead = (el: HTMLAudioElement): boolean => {
    try {
      const t = el.currentTime;
      for (let i = 0; i < el.buffered.length; i += 1) {
        if (el.buffered.start(i) <= t + 0.5 && el.buffered.end(i) > t + 1.5) {
          return true;
        }
      }
    } catch {
      // ignore
    }
    return false;
  };

  const withCacheBust = (src: string, key: string, val: number): string => {
    if (src.startsWith("blob:") || src.startsWith("data:")) return src;
    const sep = src.includes("?") ? "&" : "?";
    return `${src}${sep}${key}=${val}`;
  };

  const recoverStalledAudio = (el: HTMLAudioElement) => {
    const cur = stateRef.current.song;
    if (!cur || !isActiveRef.current || el !== audioRef.current) return;
    if (stallRecoverCountRef.current >= 3) {
      setPlaying(false);
      setPlaybackState("paused");
      return;
    }
    stallRecoverCountRef.current += 1;
    const resumeAt = el.currentTime > 0.5 ? el.currentTime : progressRef.current;
    if (resumeAt > 0.5) pendingSeekRef.current = resumeAt;
    el.src = withCacheBust(cur.src, "_recover", stallRecoverCountRef.current);
    el.load();
    // Wait briefly for metadata/seek before starting playback so audio never restarts from 0:00
    const startAfterSeek = () => {
      if (audioRef.current !== el || stateRef.current.song?.id !== cur.id) return;
      applyPendingSeek(el);
      void el
        .play()
        .then(() => {
          applyPendingSeek(el);
          setPlaying(true);
          setPlaybackState("playing");
        })
        .catch(() => {
          setPlaying(false);
          setPlaybackState("paused");
        });
    };
    if (el.readyState >= 1) {
      startAfterSeek();
    } else {
      el.addEventListener("loadedmetadata", startAfterSeek, { once: true });
    }
  };

  const scheduleStallRecovery = (el: HTMLAudioElement, delayMs: number) => {
    if (stallTimerRef.current || el !== audioRef.current || !isActiveRef.current || el.paused) return;
    if (stallRecoverCountRef.current >= 3) return;
    if (el.readyState >= 3 || hasBufferedAhead(el)) return;
    const timeAtSchedule = el.currentTime;
    stallTimerRef.current = setTimeout(() => {
      stallTimerRef.current = null;
      const activeEl = audioRef.current;
      if (!activeEl || activeEl !== el || activeEl.paused || activeEl.ended) return;
      if (activeEl.readyState >= 3 || hasBufferedAhead(activeEl)) return;
      if (Math.abs(activeEl.currentTime - timeAtSchedule) > 0.25) return;
      recoverStalledAudio(activeEl);
    }, delayMs);
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !song) return;

    let cancelled = false;
    const targetVolume = volume;
    // When the page is hidden (iPhone screen locked / backgrounded), iOS heavily
    // throttles setTimeout and may drop the audio session if play() waits behind
    // timer loops. Swap immediately with zero delay in the background.
    const isHidden = typeof document !== 'undefined' && document.hidden;

    const load = async () => {
      // A remote device never touches the audio element; it just reflects state.
      if (!isPlayer) {
        if (loadedSongIdRef.current !== song.id) {
          setProgress(0);
          setDuration(song.duration || 0);
        }
        return;
      }

      // CRITICAL: If `isPlayer` flickered (e.g. heartbeat / wake / tab switch)
      // while the EXACT SAME song is already loaded on `<audio>`, NEVER reload
      // `audio.src` and NEVER reset `audio.currentTime` back to 0!
      const alreadyLoadedSameSong =
        loadedSongIdRef.current === song.id &&
        loadedSrcRef.current === song.src &&
        Boolean(audio.src);

      if (alreadyLoadedSameSong) {
        const explicitSeek = pendingSeekRef.current;
        const explicitPlay = pendingPlayRef.current;
        pendingSeekRef.current = null;
        pendingPlayRef.current = null;
        if (explicitSeek !== null && Math.abs(audio.currentTime - explicitSeek) > 1.5) {
          if (audio.readyState >= 1 && audio.seekable.length > 0) {
            try {
              audio.currentTime = explicitSeek;
              setProgress(explicitSeek);
            } catch {
              pendingSeekRef.current = explicitSeek;
            }
          } else {
            pendingSeekRef.current = explicitSeek;
          }
        }
        if (explicitPlay === true && audio.paused) {
          audio.volume = targetVolume;
          void audio.play().then(() => setPlaying(true)).catch(() => {});
        } else if (explicitPlay === false && !audio.paused) {
          audio.pause();
          setPlaying(false);
        }
        return;
      }

      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      clearStallTimer();
      retryCountRef.current = 0;
      stallRecoverCountRef.current = 0;

      const resumeAt = pendingSeekRef.current ?? 0;
      const shouldPlay = pendingPlayRef.current ?? true;
      pendingSeekRef.current = null;
      pendingPlayRef.current = null;

      const wasAutoCrossfade = autoCrossfadeActiveRef.current;
      autoCrossfadeActiveRef.current = false;
      autoCrossfadeIdRef.current = null;

      const cfSec = crossfadeSecRef.current;
      const canCrossfade =
        shouldPlay &&
        !isHidden &&
        cfSec > 0 &&
        !audio.paused &&
        Boolean(audio.currentSrc) &&
        audio.currentTime > 0.4 &&
        resumeAt === 0;

      const outgoingDeck = canCrossfade ? audio : null;
      let targetDeck = audio;
      if (outgoingDeck) {
        const nextIdx: 0 | 1 = activeDeckRef.current === 0 ? 1 : 0;
        const altDeck = nextIdx === 0 ? deckARef.current : deckBRef.current;
        if (altDeck) {
          activeDeckRef.current = nextIdx;
          audioRef.current = altDeck;
          targetDeck = altDeck;
        }
      }

      swappingTrackRef.current = true;
      if (fadeTimerRef.current) {
        clearInterval(fadeTimerRef.current);
        fadeTimerRef.current = null;
      }
      if (!outgoingDeck) {
        stopOtherDeck(targetDeck);
      }

      loadedSongIdRef.current = song.id;
      loadedSrcRef.current = song.src;
      targetDeck.src = song.src;
      targetDeck.load();

      if (resumeAt > 0) {
        pendingSeekRef.current = resumeAt;
        setProgress(resumeAt);
      } else {
        setProgress(0);
      }
      setDuration(song.duration || 0);
      publishMetadata(song);

      if (!shouldPlay) {
        targetDeck.volume = targetVolume;
        swappingTrackRef.current = false;
        setPlaying(false);
        return;
      }

      const isTouch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
      const fadeMs = outgoingDeck ? (wasAutoCrossfade ? cfSec * 1000 : Math.min(cfSec * 1000, 1400)) : 0;
      targetDeck.volume = outgoingDeck ? 0.02 : isHidden || isTouch ? targetVolume : Math.min(targetVolume, 0.25);

      const attemptPlay = async (): Promise<void> => {
        try {
          await targetDeck.play();
        } catch (err) {
          const name = err instanceof Error ? err.name : '';
          if (name === 'AbortError' && !cancelled) {
            await new Promise((r) => setTimeout(r, 220));
            if (!cancelled) await targetDeck.play();
          } else {
            throw err;
          }
        }
      };

      try {
        await attemptPlay();
        swappingTrackRef.current = false;
        if (resumeAt > 0 && targetDeck.readyState >= 1 && Math.abs(targetDeck.currentTime - resumeAt) > 1.5) {
          try {
            targetDeck.currentTime = resumeAt;
          } catch {
            pendingSeekRef.current = resumeAt;
          }
        }
        if (cancelled) return;
        setPlaying(true);
        publishMetadata(song);
        setPlaybackState('playing');
        setPositionState(targetDeck.currentTime, targetDeck.duration || song.duration || 0);

        if (outgoingDeck && fadeMs > 0) {
          const startTime = performance.now();
          const outStartVol = outgoingDeck.volume || targetVolume;
          fadeTimerRef.current = setInterval(() => {
            if (cancelled) {
              if (fadeTimerRef.current) clearInterval(fadeTimerRef.current);
              fadeTimerRef.current = null;
              return;
            }
            const tNorm = Math.min(1, (performance.now() - startTime) / fadeMs);
            const ease = 0.5 - 0.5 * Math.cos(Math.PI * tNorm);
            try {
              targetDeck.volume = Math.min(1, Math.max(0, targetVolume * ease));
              outgoingDeck.volume = Math.min(1, Math.max(0, outStartVol * (1 - ease)));
            } catch {
              /* ignore */
            }
            if (tNorm >= 1) {
              if (fadeTimerRef.current) clearInterval(fadeTimerRef.current);
              fadeTimerRef.current = null;
              try {
                outgoingDeck.pause();
                outgoingDeck.volume = 0;
                outgoingDeck.removeAttribute("src");
                outgoingDeck.load();
              } catch {
                /* ignore */
              }
            }
          }, 40);
        } else if (!isHidden && !isTouch) {
          const steps = 6;
          for (let i = 1; i <= steps && !cancelled; i += 1) {
            targetDeck.volume = targetVolume * (0.25 + 0.75 * (i / steps));
            await new Promise((r) => setTimeout(r, 16));
          }
          if (!cancelled) targetDeck.volume = targetVolume;
        } else {
          targetDeck.volume = targetVolume;
        }
      } catch {
        swappingTrackRef.current = false;
        targetDeck.volume = targetVolume;
        if (outgoingDeck) stopOtherDeck(targetDeck);
        if (!cancelled) {
          setPlaying(false);
          setPlaybackState('paused');
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id, isPlayer]);

  useEffect(() => {
    setPlaybackClock({ progress, duration, volume });
    onTimeUpdate?.(progress, duration, playing, volume);
  }, [progress, duration, playing, volume, onTimeUpdate]);

  useEffect(() => {
    onPlayingChange?.(playing);
  }, [playing, onPlayingChange]);

  useEffect(() => {
    if (!volumeOpen) return;
    const onDown = (e: PointerEvent) => {
      if (volumeWrapRef.current && !volumeWrapRef.current.contains(e.target as Node)) {
        setVolumeOpen(false);
      }
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [volumeOpen]);

  useEffect(() => {
    if (!sleepOpen) return;
    const onDown = (e: PointerEvent) => {
      if (sleepWrapRef.current && !sleepWrapRef.current.contains(e.target as Node)) setSleepOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSleepOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [sleepOpen]);

  const commitSeekRef = useRef<(target: number) => void>(() => {});
  const applyVolumeRef = useRef<(v: number) => void>(() => {});
  const toggleMuteRef = useRef<() => void>(() => {});
  const sendControlRef = useRef<(action: string, extra?: Record<string, unknown>) => void>(() => {});
  applyVolumeRef.current = applyVolume;
  toggleMuteRef.current = toggleMute;
  sendControlRef.current = sendControl;

  useEffect(() => {
    const onSeek = (event: Event) => {
      const target = (event as CustomEvent<number>).detail;
      if (!Number.isFinite(target)) return;
      commitSeekRef.current(target);
    };
    const onRemotePlayId = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id) sendControlRef.current("play", { id });
    };
    const onVolume = (event: Event) => {
      const target = (event as CustomEvent<number>).detail;
      if (!Number.isFinite(target)) return;
      applyVolumeRef.current(target);
    };
    const onSeekBy = (event: Event) => {
      const delta = (event as CustomEvent<number>).detail;
      if (!Number.isFinite(delta)) return;
      const curState = stateRef.current;
      const basePos = isActiveRef.current && audioRef.current ? audioRef.current.currentTime : progressRef.current;
      const maxDur = (Number.isFinite(curState.duration) && curState.duration > 0 ? curState.duration : curState.song?.duration) || 0;
      const nextPos = maxDur > 0 ? Math.min(maxDur, Math.max(0, basePos + delta)) : Math.max(0, basePos + delta);
      commitSeekRef.current(nextPos);
    };
    const onMute = () => toggleMuteRef.current();
    const onPreparePaused = () => {
      pendingPlayRef.current = false;
    };
    const onToggle = () => toggleRef.current();
    const onPause = () => {
      if (!isActiveRef.current) {
        setPlaying(false);
        sendControlRef.current("pause");
        return;
      }
      const audio = audioRef.current;
      if (audio) audio.pause();
      setPlaying(false);
    };
    const onStep = (event: Event) => stepRef.current((event as CustomEvent<number>).detail);
    window.addEventListener("oto:seek", onSeek);
    window.addEventListener("oto:seek-by", onSeekBy);
    window.addEventListener("oto:remote-play-id", onRemotePlayId);
    window.addEventListener("oto:volume", onVolume);
    window.addEventListener("oto:mute", onMute);
    window.addEventListener("oto:prepare-paused", onPreparePaused);
    window.addEventListener("oto:toggle", onToggle);
    window.addEventListener("oto:pause", onPause);
    window.addEventListener("oto:step", onStep);
    return () => {
      window.removeEventListener("oto:seek", onSeek);
      window.removeEventListener("oto:seek-by", onSeekBy);
      window.removeEventListener("oto:remote-play-id", onRemotePlayId);
      window.removeEventListener("oto:volume", onVolume);
      window.removeEventListener("oto:mute", onMute);
      window.removeEventListener("oto:prepare-paused", onPreparePaused);
      window.removeEventListener("oto:toggle", onToggle);
      window.removeEventListener("oto:pause", onPause);
      window.removeEventListener("oto:step", onStep);
    };
  }, []);

  /**
   * Lock-screen and headset controls.
   *
   * Registered ONCE. Re-registering on every track change (the previous
   * behaviour) briefly removes the handlers, and iOS takes that moment to drop
   * its now-playing entry — which is why next/previous stopped working on the
   * lock screen after the first track.
   *
   * Everything the handlers need is read through refs, so the callbacks stay
   * stable while still seeing current state.
   */
  const isActiveRef = useRef(isPlayer);
  isActiveRef.current = isPlayer;

  const stateRef = useRef({ song, queue, currentIndex, repeat, shuffle, duration, playing });
  stateRef.current = { song, queue, currentIndex, repeat, shuffle, duration, playing };

  const stepRef = useRef<(delta: number) => void>(() => {});
  const toggleRef = useRef<() => void>(() => {});

  // iOS decides at first-play time whether the page may show a Now Playing
  // entry. Prime it on mount so the lock screen and Dynamic Island work from
  // the very first track.
  useEffect(() => {
    primeMediaSession();
    // Android Chrome / MIUI Browser often requires a direct user-gesture unlock
    // before <audio>.play() inside a React effect is allowed, especially over Bluetooth.
    let unlocked = false;
    const unlock = () => {
      if (unlocked) return;
      unlocked = true;
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AC) {
          const ctx = new AC();
          if (ctx.state === "suspended") void ctx.resume().catch(() => {});
          setTimeout(() => void ctx.close().catch(() => {}), 500);
        }
      } catch {
        /* ignore */
      }
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
    window.addEventListener("pointerdown", unlock, { capture: true, passive: true });
    window.addEventListener("keydown", unlock, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, []);

  useEffect(() => {
    // Deliberately omit seekbackward / seekforward: on iOS Safari, registering
    // them replaces the Lock Screen Previous / Next buttons with +/-10s skips.
    const cleanup = registerHandlers({
      play: () => {
        if (!isActiveRef.current) {
          setPlaying(true);
          sendControlRef.current("play");
          return;
        }
        const audio = audioRef.current;
        const { song: current, queue: q } = stateRef.current;
        if (!audio) return;
        if (!current && q.length > 0) {
          onIndexChangeRef.current(0);
          return;
        }
        retryCountRef.current = 0;
        stallRecoverCountRef.current = 0;
        if (current && (audio.error || !audio.currentSrc || audio.networkState === 3 || (audio.readyState === 0 && progressRef.current > 0.5))) {
          if (progressRef.current > 0.5) pendingSeekRef.current = progressRef.current;
          loadedSongIdRef.current = current.id;
          loadedSrcRef.current = current.src;
          audio.src = current.src;
          audio.load();
        }
        void audio
          .play()
          .then(() => {
            setPlaying(true);
            setPlaybackState("playing");
            setPositionState(audio.currentTime, audio.duration || current?.duration || 0);
          })
          .catch(() => setPlaying(false));
      },
      pause: () => {
        if (!isActiveRef.current) {
          setPlaying(false);
          sendControlRef.current("pause");
          return;
        }
        const audio = audioRef.current;
        audio?.pause();
        stopOtherDeck(audio);
        setPlaying(false);
        setPlaybackState("paused");
        if (audio) setPositionState(audio.currentTime, audio.duration || stateRef.current.duration || 0);
      },
      previoustrack: () => stepRef.current(-1),
      nexttrack: () => stepRef.current(1),
      seekto: (seconds) => {
        const audio = audioRef.current;
        if (!audio) return;
        const dur = audio.duration || stateRef.current.duration || 0;
        const clamped = dur > 0 ? Math.min(Math.max(0, seconds), dur) : Math.max(0, seconds);
        audio.currentTime = clamped;
        setProgress(clamped);
        setPositionState(clamped, dur);
      },
      stop: () => {
        const audio = audioRef.current;
        if (!audio) return;
        audio.pause();
        audio.currentTime = 0;
        setPlaying(false);
        setPlaybackState("paused");
      },
    });
    return cleanup;
  }, []);

  function toggle() {
    if (!isActiveRef.current) {
      setPlaying((p) => !p);
      sendControl("toggle");
      return;
    }
    if (!song) {
      if (queue.length > 0) onIndexChange(0);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      stopOtherDeck(audio);
      setPlaying(false);
    } else {
      retryCountRef.current = 0;
      stallRecoverCountRef.current = 0;
      // Ensure src is loaded if a previous load was interrupted, errored, or stalled
      if ((audio.error || !audio.currentSrc || audio.networkState === 3 || (audio.readyState === 0 && progressRef.current > 0.5)) && song.src) {
        if (progressRef.current > 0.5) pendingSeekRef.current = progressRef.current;
        loadedSongIdRef.current = song.id;
        loadedSrcRef.current = song.src;
        audio.src = song.src;
        audio.load();
      }
      audio.volume = volume;
      void audio
        .play()
        .then(() => {
          setPlaying(true);
          setPlaybackState("playing");
        })
        .catch(() => {
          if (song.src) {
            if (progressRef.current > 0.5) pendingSeekRef.current = progressRef.current;
            audio.src = withCacheBust(song.src, "_resume", 1);
            audio.load();
            void audio
              .play()
              .then(() => {
                setPlaying(true);
                setPlaybackState("playing");
              })
              .catch(() => {
                setPlaying(false);
                setPlaybackState("paused");
              });
            return;
          }
          setPlaying(false);
          setPlaybackState("paused");
        });
    }
  }

  const onIndexChangeRef = useRef(onIndexChange);
  onIndexChangeRef.current = onIndexChange;

  function step(delta: number) {
    // Apple Music / Spotify behavior: pressing Previous after 3.5s restarts the current song
    const currentPos = isActiveRef.current && audioRef.current ? audioRef.current.currentTime : progress;
    if (delta < 0 && song && currentPos > 3.5) {
      commitSeek(0);
      return;
    }
    if (!isActiveRef.current) {
      sendControl(delta > 0 ? "next" : "previous");
      return;
    }
    if (queue.length === 0) return;
    if (currentIndex < 0) {
      onIndexChange(0);
      return;
    }
    if (shuffle && queue.length > 1 && delta > 0) {
      let nextIdx = currentIndex;
      while (nextIdx === currentIndex) {
        nextIdx = Math.floor(Math.random() * queue.length);
      }
      onIndexChange(nextIdx);
      return;
    }
    const next = currentIndex + delta;
    if (next >= queue.length) {
      if (repeat === "off") {
        setPlaying(false);
        return;
      }
      onIndexChange(0);
      return;
    }
    onIndexChange((next + queue.length) % queue.length);
  }

  // Keep the stable Media Session handlers pointed at the latest closures.
  stepRef.current = step;
  toggleRef.current = toggle;

  const progressRef = useRef(progress);
  progressRef.current = progress;

  const effectiveDuration =
    (Number.isFinite(duration) && duration > 0 ? duration : 0) ||
    (song?.duration && Number.isFinite(song.duration) && song.duration > 0 ? song.duration : 0);

  function calcBarTime(clientX: number, el: HTMLElement): number | null {
    if (!effectiveDuration || !Number.isFinite(effectiveDuration)) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return null;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return ratio * effectiveDuration;
  }

  function canSeekTo(el: HTMLAudioElement, _target: number, durHint = 0): boolean {
    if (el.readyState < 1) return false;
    if (el.seekable.length > 0) return true;
    const knownDur = (Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0) || durHint;
    return knownDur > 0;
  }

  function applyPendingSeek(el: HTMLAudioElement) {
    if (pendingSeekRef.current === null) return;
    const target = pendingSeekRef.current;
    if (!canSeekTo(el, target, effectiveDuration)) return;
    try {
      el.currentTime = target;
      // Verify browser didn't silently clamp currentTime back to 0 before seekable range loaded
      if (Math.abs(el.currentTime - target) <= 2.5 || target <= 2.5) {
        pendingSeekRef.current = null;
        seekLockUntilRef.current = performance.now() + 1200;
        setProgress(el.currentTime);
      } else {
        pendingSeekRef.current = target;
      }
    } catch {
      pendingSeekRef.current = target;
    }
  }

  function commitSeek(target: number) {
    if (!Number.isFinite(target)) return;
    const maxDur =
      effectiveDuration ||
      (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0
        ? audioRef.current.duration
        : 0);
    const clamped = maxDur > 0 ? Math.min(maxDur, Math.max(0, target)) : Math.max(0, target);
    setProgress(clamped);
    seekLockUntilRef.current = performance.now() + 1500;

    if (!isActiveRef.current) {
      sendControl("seek", { position: clamped });
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (!canSeekTo(audio, clamped, maxDur)) {
      pendingSeekRef.current = clamped;
      return;
    }
    try {
      pendingSeekRef.current = null;
      audio.currentTime = clamped;
    } catch {
      pendingSeekRef.current = clamped;
    }
  }

  commitSeekRef.current = commitSeek;

  const pct = effectiveDuration ? Math.min(100, Math.max(0, (progress / effectiveDuration) * 100)) : 0;

  // Preload upcoming track cover & metadata once current track has played past 5s
  const nextTrack =
    !shuffle && repeat !== "one" && currentIndex >= 0 && queue.length > 1
      ? queue[(currentIndex + 1) % queue.length]
      : undefined;
  const shouldPreloadNext = Boolean(isPlayer && playing && nextTrack && nextTrack.id !== song?.id && progress > 5);

  useEffect(() => {
    if (!shouldPreloadNext || !nextTrack?.coverUrl) return;
    const img = new Image();
    img.src = thumbUrl(nextTrack.coverUrl, 320);
  }, [shouldPreloadNext, nextTrack?.coverUrl]);

  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-4 z-40 px-4"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {shouldPreloadNext && nextTrack && (
        <audio preload="metadata" src={nextTrack.src} muted aria-hidden className="hidden" />
      )}
      {([0, 1] as const).map((deckIdx) => (
        <audio
          key={deckIdx}
          ref={(el) => {
            if (deckIdx === 0) deckARef.current = el;
            else deckBRef.current = el;
            if (activeDeckRef.current === deckIdx) audioRef.current = el;
          }}
          preload="auto"
          playsInline
          onPlay={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            previewController.stop();
            setPlaying(true);
            setPlaybackState("playing");
            if (stateRef.current.song) publishMetadata(stateRef.current.song);
            setPositionState(el.currentTime, el.duration || stateRef.current.song?.duration || 0);
          }}
          onPlaying={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            clearStallTimer();
            retryCountRef.current = 0;
            stallRecoverCountRef.current = 0;
          }}
          onWaiting={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current || el.paused) return;
            scheduleStallRecovery(el, 10000);
          }}
          onStalled={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current || el.paused) return;
            // `stalled` fires whenever the browser pauses network prefetch; only recover if buffer is genuinely empty
            if (el.readyState < 3 && !hasBufferedAhead(el)) {
              scheduleStallRecovery(el, 10000);
            }
          }}
          onPause={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current || swappingTrackRef.current) return;
            clearStallTimer();
            setPlaying(false);
            setPlaybackState("paused");
            setPositionState(el.currentTime, el.duration || stateRef.current.song?.duration || 0);
          }}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            clearStallTimer();
            if (scrubbingRef.current || el.seeking || performance.now() < seekLockUntilRef.current) return;
            const curTime = el.currentTime;
            setProgress(curTime);

            const cfSec = crossfadeSecRef.current;
            const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : stateRef.current.duration;
            const isHidden = typeof document !== "undefined" && document.hidden;
            if (
              cfSec > 0 &&
              !isHidden &&
              !el.paused &&
              dur > cfSec + 6 &&
              repeat !== "one" &&
              sleepTimer.mode !== "track" &&
              stateRef.current.song &&
              autoCrossfadeIdRef.current !== stateRef.current.song.id &&
              queue.length > 1
            ) {
              const remaining = dur - curTime;
              if (remaining > 0.2 && remaining <= cfSec) {
                autoCrossfadeIdRef.current = stateRef.current.song.id;
                autoCrossfadeActiveRef.current = true;
                step(1);
              }
            }
          }}
          onDurationChange={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            if (Number.isFinite(el.duration) && el.duration > 0) {
              setDuration(el.duration);
            }
            applyPendingSeek(el);
          }}
          onCanPlay={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            applyPendingSeek(el);
          }}
          onProgress={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            applyPendingSeek(el);
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            const dur =
              (Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0) ||
              song?.duration ||
              0;
            if (dur > 0) setDuration(dur);
            applyPendingSeek(el);
            if (stateRef.current.song) publishMetadata(stateRef.current.song);
            setPositionState(el.currentTime, dur);
          }}
          onSeeked={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            seekLockUntilRef.current = 0;
            if (!scrubbingRef.current) setProgress(el.currentTime);
            setPositionState(
              el.currentTime,
              (Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0) || stateRef.current.duration || 0,
            );
          }}
          onError={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            const cur = stateRef.current.song;
            if (!cur || !isActiveRef.current) return;
            if (retryCountRef.current >= 2) {
              setPlaying(false);
              return;
            }
            retryCountRef.current += 1;
            const resumeAt = el.currentTime > 1 ? el.currentTime : progressRef.current;
            if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              const audio = audioRef.current;
              if (!audio || stateRef.current.song?.id !== cur.id) return;
              if (resumeAt > 1) pendingSeekRef.current = resumeAt;
              audio.src = withCacheBust(cur.src, "_retry", retryCountRef.current);
              audio.load();
              const startAfterSeek = () => {
                if (audioRef.current !== audio || stateRef.current.song?.id !== cur.id) return;
                applyPendingSeek(audio);
                void audio.play().then(() => {
                  applyPendingSeek(audio);
                  setPlaying(true);
                }).catch(() => setPlaying(false));
              };
              if (audio.readyState >= 1) {
                startAfterSeek();
              } else {
                audio.addEventListener("loadedmetadata", startAfterSeek, { once: true });
              }
            }, 600 * retryCountRef.current);
          }}
          onEnded={(e) => {
            const el = e.currentTarget;
            if (el !== audioRef.current) return;
            clearStallTimer();
            if (sleepTimer.mode === "track") {
              el.pause();
              setPlaying(false);
              onSleepTimerTriggered?.();
              return;
            }
            if (repeat === "one") {
              el.currentTime = 0;
              setProgress(0);
              void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
              return;
            }
            step(1);
          }}
        />
      ))}

      <div className="hidden w-full grid-cols-1 items-end md:grid">
        <div
          aria-hidden={!barCollapsed}
          className={`oto-glass col-start-1 row-start-1 relative flex h-[52px] w-full max-w-[290px] items-center gap-2 justify-self-end overflow-hidden rounded-full pl-2 pr-2.5 shadow-2xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            barCollapsed
              ? "pointer-events-auto translate-x-0 scale-100 opacity-100"
              : "pointer-events-none translate-x-6 scale-95 opacity-0"
          }`}
        >
          <button
            type="button"
            tabIndex={barCollapsed ? 0 : -1}
            onClick={song ? onOpenFullscreen : () => toggleBarCollapsed(false)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            {song?.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumbUrl(song.coverUrl, 160)} alt="" className="size-8 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-xs text-[var(--tint-text)]">♪</span>
            )}
            <div className="min-w-0 flex-1 pr-1">
              <p className="truncate text-[12.5px] font-semibold leading-tight text-white">
                {song ? song.title : "OTO Music"}
              </p>
              {song && <p className="truncate text-[10.5px] leading-tight text-white/60">{song.artist}</p>}
            </div>
          </button>
          <button
            type="button"
            tabIndex={barCollapsed ? 0 : -1}
            onClick={toggle}
            disabled={queue.length === 0}
            aria-label={playing ? t("player.pause") : t("player.play")}
            className="press grid size-8 shrink-0 place-items-center rounded-full text-white hover:bg-white/12 disabled:opacity-35"
          >
            {playing ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="7 4 20 12 7 20 7 4" />
              </svg>
            )}
          </button>
          <button
            type="button"
            tabIndex={barCollapsed ? 0 : -1}
            onClick={() => toggleBarCollapsed(false)}
            aria-label={t("player.expandBar")}
            title={t("player.expandBar")}
            className="press grid size-7 shrink-0 place-items-center rounded-full text-white/75 hover:bg-white/12 hover:text-white"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          {song && pct > 0 && (
            <span aria-hidden className="pointer-events-none absolute inset-x-4 bottom-[2px] h-[2px] overflow-hidden rounded-full bg-white/15">
              <span
                className="block h-full w-full origin-left rounded-full bg-white/90 will-change-transform"
                style={{ transform: `scaleX(${pct / 100})` }}
              />
            </span>
          )}
        </div>

        <div
          data-tour="playbar-controls"
          aria-hidden={barCollapsed}
          className={`oto-glass col-start-1 row-start-1 flex h-[60px] w-full max-w-[760px] items-center gap-3 justify-self-center rounded-full pl-4 pr-2.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            barCollapsed
              ? "pointer-events-none translate-x-10 scale-[0.94] opacity-0"
              : "pointer-events-auto translate-x-0 scale-100 opacity-100"
          }`}
        >
        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={onToggleShuffle}
            aria-pressed={shuffle}
            aria-label="Shuffle"
            title="Shuffle"
            className={`press hidden size-7 place-items-center rounded-full transition-colors hover:bg-white/10 sm:grid ${
              shuffle ? "text-[var(--tint-text)]" : "text-white/45 hover:text-white/85"
            }`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="16 3 21 3 21 8" />
              <line x1="4" y1="20" x2="21" y2="3" />
              <polyline points="21 16 21 21 16 21" />
              <line x1="15" y1="15" x2="21" y2="21" />
              <line x1="4" y1="4" x2="9" y2="9" />
            </svg>
          </button>

          <button
            onClick={() => step(-1)}
            aria-label="Previous"
            disabled={queue.length === 0}
            className="press grid size-8 place-items-center rounded-full text-white/95 hover:bg-white/10 disabled:opacity-35"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M11 19V5l-9 7 9 7zm11 0V5l-9 7 9 7z" />
            </svg>
          </button>

          <button
            onClick={toggle}
            aria-label={playing ? "Pause" : "Play"}
            disabled={queue.length === 0}
            className="press grid size-9 place-items-center rounded-full text-white hover:bg-white/12 disabled:opacity-35"
          >
            {playing ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="7 4 20 12 7 20 7 4" />
              </svg>
            )}
          </button>

          <button
            onClick={() => step(1)}
            aria-label="Next"
            disabled={queue.length === 0}
            className="press grid size-8 place-items-center rounded-full text-white/95 hover:bg-white/10 disabled:opacity-35"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M13 5v14l9-7-9-7zM2 5v14l9-7-9-7z" />
            </svg>
          </button>

          <button
            onClick={onCycleRepeat}
            aria-pressed={repeat !== "off"}
            aria-label={repeat === "one" ? "Repeat One" : repeat === "all" ? "Repeat All" : "Repeat Off"}
            title={repeat === "one" ? "Repeat One" : repeat === "all" ? "Repeat All" : "Repeat Off"}
            className={`press relative hidden size-7 place-items-center rounded-full transition-colors hover:bg-white/10 sm:grid ${
              repeat !== "off" ? "text-[var(--tint-text)]" : "text-white/45 hover:text-white/85"
            }`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="17 1 21 5 17 9" />
              <path d="M3 11V9a4 4 0 0 1 4-4h14" />
              <polyline points="7 23 3 19 7 15" />
              <path d="M21 13v2a4 4 0 0 1-4 4H3" />
            </svg>
            {repeat === "one" && (
              <span className="absolute -right-0.5 -top-0.5 grid size-3.5 place-items-center rounded-full bg-[var(--tint)] text-[8px] font-bold leading-none text-white">
                1
              </span>
            )}
          </button>

          {/* Which device is producing sound. Hidden until a second device
              connects, so a single-device user never sees it. */}
          {devices.length > 0 && (
            <DevicePicker
              devices={devices}
              activeId={activeId}
              deviceId={deviceId}
              onTransfer={(id) => void transferTo(id)}
            />
          )}
        </div>

        {song ? (
          <div className="relative flex h-full min-w-0 flex-1 flex-col justify-end pb-[7px] pt-[6px]">
            <div
              className={`flex items-center gap-2.5 transition-all duration-200 ease-out ${
                scrubActive
                  ? "pointer-events-none -translate-y-1.5 scale-[0.97] opacity-15 blur-[5px]"
                  : "translate-y-0 scale-100 opacity-100 blur-0"
              }`}
            >
              <button
                onClick={onOpenFullscreen}
                aria-label="Open fullscreen player and lyrics"
                title="Open Fullscreen Lyrics"
                className="press group relative size-9 shrink-0 overflow-hidden rounded-[7px] bg-white/10 shadow-sm"
              >
                {song.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbUrl(song.coverUrl, 160)} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="grid h-full w-full place-items-center text-sm text-white/60">♪</span>
                )}
                <span className="absolute inset-0 grid place-items-center bg-black/55 text-white opacity-0 backdrop-blur-[2px] transition-opacity duration-150 group-hover:opacity-100">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 3 21 3 21 9" />
                    <polyline points="9 21 3 21 3 15" />
                    <line x1="21" y1="3" x2="14" y2="10" />
                    <line x1="3" y1="21" x2="10" y2="14" />
                  </svg>
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-[1.2] text-white">{song.title}</p>
                <p className="mt-0.5 truncate text-[11.5px] leading-[1.2] text-white/65">
                  {song.artist}
                  {song.album && song.album !== "Unknown Album" ? ` — ${song.album}` : ""}
                </p>
              </div>
            </div>

            <div
              aria-hidden={!scrubActive}
              className={`pointer-events-none absolute inset-x-0 bottom-[19px] flex items-center justify-between transition-all duration-200 ease-out ${
                scrubActive ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
              }`}
            >
              <span className="tabular text-[13px] font-semibold tracking-tight text-white drop-shadow-sm">
                {fmtTime(progress)}
              </span>
              <span className="tabular text-[13px] font-semibold tracking-tight text-white/85 drop-shadow-sm">
                -{fmtTime(Math.max(0, effectiveDuration - progress))}
              </span>
            </div>

            <div
              role="slider"
              tabIndex={0}
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={Math.round(effectiveDuration)}
              aria-valuenow={Math.round(progress)}
              onPointerEnter={() => setScrubHover(true)}
              onPointerLeave={() => {
                if (!scrubbingRef.current) setScrubHover(false);
              }}
              onPointerDown={(e) => {
                const t = calcBarTime(e.clientX, e.currentTarget);
                if (t === null) return;
                try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
                scrubbingRef.current = true;
                scrubTargetRef.current = t;
                setScrubbing(true);
                setProgress(t);
              }}
              onPointerMove={(e) => {
                if (!scrubbingRef.current) return;
                const t = calcBarTime(e.clientX, e.currentTarget);
                if (t === null) return;
                scrubTargetRef.current = t;
                setProgress(t);
              }}
              onPointerUp={(e) => {
                if (!scrubbingRef.current) return;
                const hasCoords = e.clientX !== 0 || e.clientY !== 0;
                const t = (hasCoords ? calcBarTime(e.clientX, e.currentTarget) : null) ?? scrubTargetRef.current;
                scrubbingRef.current = false;
                scrubTargetRef.current = null;
                setScrubbing(false);
                setScrubHover(false);
                if (t !== null) commitSeek(t);
              }}
              onPointerCancel={() => {
                if (!scrubbingRef.current) return;
                const t = scrubTargetRef.current;
                scrubbingRef.current = false;
                scrubTargetRef.current = null;
                setScrubbing(false);
                setScrubHover(false);
                if (t !== null) commitSeek(t);
              }}
              onLostPointerCapture={() => {
                if (!scrubbingRef.current) return;
                const t = scrubTargetRef.current;
                scrubbingRef.current = false;
                scrubTargetRef.current = null;
                setScrubbing(false);
                setScrubHover(false);
                if (t !== null) commitSeek(t);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  commitSeek(progress + 5);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  commitSeek(progress - 5);
                }
              }}
              className="relative z-10 -mb-1 -mt-1 flex h-6 cursor-pointer select-none touch-none items-end pb-1"
            >
              <div
                className={`relative w-full overflow-hidden rounded-full bg-white/25 transition-all duration-200 ease-out ${
                  scrubActive ? "h-[7px]" : "h-[2.5px]"
                }`}
              >
                <div
                  className="h-full w-full origin-left rounded-full bg-white will-change-transform"
                  style={{ transform: `scaleX(${pct / 100})` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2 text-white/45">
            <span className="text-base text-[var(--tint-text)]">♪</span>
            <span className="truncate text-xs font-medium">{t("player.idlePrompt")}</span>
          </div>
        )}

        <div
          ref={volumeWrapRef}
          onWheel={(e) => {
            e.preventDefault();
            const stepDelta = e.deltaY < 0 ? 0.05 : -0.05;
            applyVolume(volume + stepDelta);
          }}
          className="flex shrink-0 items-center gap-1"
        >
          {/* Secondary utility buttons (smoothly tuck away while volume slider expands) */}
          <div
            aria-hidden={volumeOpen}
            className={`flex items-center gap-1 overflow-hidden transition-[width,opacity,transform] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              volumeOpen
                ? "pointer-events-none w-0 scale-90 opacity-0"
                : "w-[110px] scale-100 opacity-100"
            }`}
          >
            <div className="relative" ref={sleepWrapRef}>
              <button
                type="button"
                tabIndex={volumeOpen ? -1 : 0}
                onClick={() => setSleepOpen((v) => !v)}
                aria-expanded={sleepOpen}
                aria-label="Sleep Timer"
                title={
                  sleepTimer.mode === "track"
                    ? "Sleep after this track"
                    : sleepTimer.mode === "until" && sleepRemainingSec !== null
                      ? `Sleep in ${fmtTime(sleepRemainingSec)}`
                      : "Sleep Timer"
                }
                className={`press flex h-8 items-center gap-1 rounded-full px-2 transition-colors hover:bg-white/10 ${
                  sleepTimer.mode !== "off" ? "bg-white/15 text-[var(--tint-text)]" : "text-white/75 hover:text-white"
                }`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
                {sleepTimer.mode === "track" && <span className="text-[10px] font-semibold">End</span>}
                {sleepTimer.mode === "until" && sleepRemainingSec !== null && (
                  <span className="tabular text-[10px] font-semibold">{fmtTime(sleepRemainingSec)}</span>
                )}
              </button>
              {sleepOpen && !volumeOpen && (
                <div
                  role="menu"
                  aria-label="Sleep Timer"
                  className="oto-glass absolute bottom-[calc(100%+8px)] right-0 z-40 w-44 overflow-hidden rounded-[16px] p-1 text-white"
                  style={{
                    transformOrigin: "bottom right",
                    animation: "oto-menu-in 220ms cubic-bezier(0.32, 0.72, 0, 1) both",
                  }}
                >
                  <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/45">
                    {t("player.sleepTimer")}
                  </p>
                  {[
                    { label: t("player.timerOff"), active: sleepTimer.mode === "off", run: () => onSetSleepTimer({ mode: "off" }) },
                    { label: t("player.timerTrack"), active: sleepTimer.mode === "track", run: () => onSetSleepTimer({ mode: "track" }) },
                    { label: t("player.min15"), active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 15 * 60_000 }) },
                    { label: t("player.min30"), active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 30 * 60_000 }) },
                    { label: t("player.min45"), active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 45 * 60_000 }) },
                    { label: t("player.hour1"), active: false, run: () => onSetSleepTimer({ mode: "until", endsAt: Date.now() + 60 * 60_000 }) },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        opt.run();
                        setSleepOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-[11px] px-3 py-1.5 text-left text-[12.5px] transition-colors ${
                        opt.active ? "bg-white/14 font-semibold text-white" : "text-white/80 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {opt.active && <span className="text-[var(--tint-text)]">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              tabIndex={volumeOpen ? -1 : 0}
              onClick={() => onToggleRightPanel("lyrics")}
              aria-pressed={rightPanel === "lyrics"}
              aria-label="Lyrics"
              title="Lyrics"
              className={`press grid size-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-white/10 ${
                rightPanel === "lyrics" ? "bg-white/15 text-[var(--tint-text)]" : "text-white/80 hover:text-white"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                <path d="M9 10h.01M14 10h.01" strokeWidth="3" />
              </svg>
            </button>

            <button
              tabIndex={volumeOpen ? -1 : 0}
              onClick={() => onToggleRightPanel("queue")}
              aria-pressed={rightPanel === "queue"}
              aria-label="Playing Next Queue"
              title="Playing Next"
              className={`press grid size-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-white/10 ${
                rightPanel === "queue" ? "bg-white/15 text-[#0a84ff]" : "text-white/80 hover:text-white"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <line x1="9" y1="6" x2="20" y2="6" />
                <line x1="9" y1="12" x2="20" y2="12" />
                <line x1="9" y1="18" x2="20" y2="18" />
                <circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none" />
                <circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
                <circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none" />
              </svg>
            </button>
          </div>

          {/* Smoothly expanding/collapsing volume pill */}
          <div
            className={`flex items-center rounded-full border transition-[background-color,border-color,padding,box-shadow] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              volumeOpen
                ? "border-white/18 bg-white/[0.09] p-0.5 pl-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]"
                : "border-transparent bg-transparent p-0 shadow-none"
            }`}
          >
            <div
              aria-hidden={!volumeOpen}
              className={`flex origin-right items-center gap-2 overflow-hidden transition-[width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                volumeOpen
                  ? "mr-1.5 w-[112px] scale-x-100 opacity-100"
                  : "pointer-events-none mr-0 w-0 scale-x-75 opacity-0"
              }`}
            >
              <span className="tabular w-7 shrink-0 text-right text-[11px] font-semibold text-white/75">
                {Math.round(volume * 100)}%
              </span>
              <div
                role="slider"
                tabIndex={volumeOpen ? 0 : -1}
                aria-label={t("player.volume")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(volume * 100)}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  const rect = e.currentTarget.getBoundingClientRect();
                  const next = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                  applyVolume(next);
                }}
                onPointerMove={(e) => {
                  if (e.buttons !== 1) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const next = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                  applyVolume(next);
                }}
                className="group -my-2 flex h-7 w-[74px] shrink-0 cursor-pointer select-none touch-none items-center"
              >
                <div className="h-[5px] w-full overflow-hidden rounded-full bg-white/25 transition-[height] duration-150 group-hover:h-[7px]">
                  <div
                    className="h-full w-full origin-left rounded-full bg-white transition-transform duration-100 ease-out will-change-transform"
                    style={{ transform: `scaleX(${Math.min(1, Math.max(0, volume))})` }}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setVolumeOpen((v) => !v)}
              onContextMenu={(e) => {
                e.preventDefault();
                toggleMute();
              }}
              aria-expanded={volumeOpen}
              aria-label={volumeOpen ? "Collapse volume slider" : t("player.volume")}
              title={`${t("player.volume")} (${Math.round(volume * 100)}%)`}
              className={`press grid size-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-white/15 ${
                volume <= 0.005
                  ? "text-[var(--danger)]"
                  : volumeOpen
                    ? "bg-white/15 text-white"
                    : "text-white/85 hover:text-white"
              }`}
            >
              {volume <= 0.005 ? (
                <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                  <line x1="23" y1="9" x2="17" y2="15" />
                  <line x1="17" y1="9" x2="23" y2="15" />
                </svg>
              ) : (
                <svg className="size-4" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M11 5L6 9H2v6h4l5 4V5zm4.54 3.46a5 5 0 0 1 0 7.07l1.41 1.41a7 7 0 0 0 0-9.9l-1.41 1.42z" />
                </svg>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => toggleBarCollapsed(true)}
            aria-label={t("player.collapseBar")}
            title={t("player.collapseBar")}
            className="press grid size-7 shrink-0 place-items-center rounded-full text-white/50 transition-colors hover:bg-white/10 hover:text-white"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
