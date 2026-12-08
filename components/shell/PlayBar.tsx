'use client';

import { useEffect, useRef, useState } from 'react';
import type { Song } from '../types';
import { fmtTime } from '@/lib/client';

export interface PlayBarHandle {
  seek: (seconds: number) => void;
}

interface PlayBarProps {
  queue: Song[];
  currentIndex: number;
  onIndexChange: (index: number) => void;
  onTimeUpdate?: (progress: number, duration: number, playing: boolean) => void;
}

/**
 * The floating bar at the bottom of the window, matching Apple Music's
 * translucent player: transport on the left, scrubber in the centre, volume and
 * queue controls on the right.
 *
 * It owns the single <audio> element for the whole app.
 */
export default function PlayBar({ queue, currentIndex, onIndexChange, onTimeUpdate }: PlayBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [repeat, setRepeat] = useState<'off' | 'all'>('all');
  const [scrubbing, setScrubbing] = useState(false);

  const song = queue[currentIndex];

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !song) return;
    audio.src = song.src;
    audio.currentTime = 0;
    setProgress(0);
    setDuration(song.duration || 0);
    if (playing) void audio.play().catch(() => setPlaying(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [song?.id]);

  useEffect(() => {
    onTimeUpdate?.(progress, duration, playing);
  }, [progress, duration, playing, onTimeUpdate]);

  // The now-playing pane is a sibling, not a parent, so it steers the single
  // audio element through these window-level commands.
  useEffect(() => {
    const onSeek = (event: Event) => {
      const target = (event as CustomEvent<number>).detail;
      const audio = audioRef.current;
      if (!audio || !Number.isFinite(target)) return;
      audio.currentTime = target;
      setProgress(target);
    };
    const onToggle = () => toggle();
    window.addEventListener('oto:seek', onSeek);
    window.addEventListener('oto:toggle', onToggle);
    return () => {
      window.removeEventListener('oto:seek', onSeek);
      window.removeEventListener('oto:toggle', onToggle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration]);

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      void audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    }
  }

  function step(delta: number) {
    if (queue.length === 0) return;
    const next = currentIndex + delta;
    if (next >= queue.length) {
      if (repeat === 'off') {
        setPlaying(false);
        return;
      }
      onIndexChange(0);
      return;
    }
    onIndexChange((next + queue.length) % queue.length);
  }

  function seekTo(clientX: number, el: HTMLElement) {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setProgress(ratio * duration);
  }

  if (!song) return null;

  const pct = duration ? Math.min(100, (progress / duration) * 100) : 0;

  return (
    <div
      className="oto-glass absolute inset-x-0 bottom-0 z-40 border-t border-[var(--sep)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => {
          if (!scrubbing) setProgress(e.currentTarget.currentTime);
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || song.duration)}
        onEnded={() => step(1)}
      />

      {/* Compact layout: transport on the left, scrubber fills the middle */}
      <div className="mx-auto flex h-[72px] max-w-[1400px] items-center gap-3 px-4">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            onClick={() => step(-1)}
            aria-label="Previous"
            className="press hidden shrink-0 text-lg text-label-2 hover:text-label sm:block"
          >
            ⏮
          </button>
          <button
            onClick={toggle}
            aria-label={playing ? 'Pause' : 'Play'}
            className="press grid size-9 shrink-0 place-items-center rounded-full text-lg text-label"
          >
            {playing ? '❚❚' : '▶'}
          </button>
          <button
            onClick={() => step(1)}
            aria-label="Next"
            className="press hidden shrink-0 text-lg text-label-2 hover:text-label sm:block"
          >
            ⏭
          </button>

          {song.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={song.coverUrl} alt="" className="size-11 shrink-0 rounded-[var(--r-sm)] object-cover" />
          ) : (
            <span className="grid size-11 shrink-0 place-items-center rounded-[var(--r-sm)] bg-surface-2 text-label-4">
              ♪
            </span>
          )}

          <div className="hidden min-w-0 max-w-[180px] md:block">
            <p className="t-caption truncate font-medium">{song.title}</p>
            <p className="t-caption-2 truncate text-label-3">{song.artist}</p>
          </div>
        </div>

        <div className="hidden flex-[2] items-center gap-2 sm:flex">
          <span className="t-caption-2 tabular w-9 shrink-0 text-right text-label-3">{fmtTime(progress)}</span>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(progress)}
            onPointerDown={(e) => {
              setScrubbing(true);
              seekTo(e.clientX, e.currentTarget);
            }}
            onPointerUp={(e) => {
              seekTo(e.clientX, e.currentTarget);
              setScrubbing(false);
            }}
            onKeyDown={(e) => {
              const audio = audioRef.current;
              if (!audio) return;
              if (e.key === 'ArrowRight') {
                audio.currentTime = Math.min(duration, audio.currentTime + 5);
                setProgress(audio.currentTime);
              }
              if (e.key === 'ArrowLeft') {
                audio.currentTime = Math.max(0, audio.currentTime - 5);
                setProgress(audio.currentTime);
              }
              if (e.key === ' ') {
                e.preventDefault();
                toggle();
              }
            }}
            className="group h-1 flex-1 cursor-pointer rounded-full bg-label-4"
          >
            <div className="h-full rounded-full bg-label transition-none" style={{ width: `${pct}%` }} />
          </div>
          <span className="t-caption-2 tabular w-9 shrink-0 text-label-3">-{fmtTime(Math.max(0, duration - progress))}</span>
        </div>

        <div className="flex flex-1 items-center justify-end gap-3">
          <button
            onClick={() => setRepeat((r) => (r === 'all' ? 'off' : 'all'))}
            aria-pressed={repeat === 'all'}
            aria-label="Repeat"
            className={`press hidden text-sm sm:block ${repeat === 'all' ? 'text-accent-text' : 'text-label-3'}`}
          >
            ↻
          </button>

          <label className="hidden items-center gap-1.5 md:flex">
            <span className="sr-only">Volume</span>
            <span aria-hidden className="text-xs text-label-3">
              ♪
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => {
                const next = Number(e.target.value);
                setVolume(next);
                if (audioRef.current) audioRef.current.volume = next;
              }}
              className="w-20 accent-[var(--label)]"
            />
          </label>

          <div className="t-caption tabular hidden text-label-3 sm:block">
            {currentIndex + 1} / {queue.length}
          </div>
        </div>
      </div>
    </div>
  );
}
