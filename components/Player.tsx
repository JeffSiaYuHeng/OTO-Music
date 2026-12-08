'use client';

import { useEffect, useRef, useState } from 'react';
import type { Song } from './types';
import { fmtTime } from '@/lib/client';

interface PlayerProps {
  queue: Song[];
  currentIndex: number;
  onIndexChange: (index: number) => void;
}

/**
 * Persistent mini player (§6.5 geometry, §2.4 player motion).
 * Owns the single <audio> element so navigation never interrupts playback.
 */
export default function Player({ queue, currentIndex, onIndexChange }: PlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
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

  function toggle() {
    const audio = audioRef.current;
    if (!audio || !song) return;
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
    if (shuffle && queue.length > 1) {
      let next = currentIndex;
      while (next === currentIndex) next = Math.floor(Math.random() * queue.length);
      onIndexChange(next);
      return;
    }
    onIndexChange((currentIndex + delta + queue.length) % queue.length);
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
      // §6.5: sits above the home indicator
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      className="oto-glass fixed inset-x-0 bottom-0 z-40 rounded-t-2xl"
    >
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => {
          if (!scrubbing) setProgress(e.currentTarget.currentTime);
        }}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || song.duration)}
        onEnded={() => step(1)}
      />

      <div className="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-2.5">
        {song.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={song.coverUrl}
            alt=""
            className="shrink-0 rounded-[var(--r-md)] object-cover"
            style={{ width: 'var(--cover-mini)', height: 'var(--cover-mini)' }}
          />
        ) : (
          <div
            className="flex shrink-0 items-center justify-center rounded-[var(--r-md)] bg-surface-2 text-label-3"
            style={{ width: 'var(--cover-mini)', height: 'var(--cover-mini)' }}
          >
            ♪
          </div>
        )}

        <div className="min-w-0 flex-1">
          <p className="t-headline truncate">{song.title}</p>
          <p className="t-subheadline truncate text-label-2">{song.artist}</p>

          <div
            role="slider"
            tabIndex={0}
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(progress)}
            aria-valuetext={`${fmtTime(progress)} of ${fmtTime(duration)}`}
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
            className="mt-1.5 cursor-pointer rounded-full bg-label-4"
            style={{ height: 'var(--progress-track)' }}
          >
            <div
              className="rounded-full bg-accent"
              style={{ width: `${pct}%`, height: 'var(--progress-track)' }}
            />
          </div>
        </div>

        <span className="t-footnote tabular hidden shrink-0 text-label-3 sm:block">
          {fmtTime(progress)} / {fmtTime(duration)}
        </span>

        <button
          onClick={() => setShuffle((s) => !s)}
          aria-pressed={shuffle}
          aria-label="Shuffle"
          className={`hit-44 press rounded-lg px-2 py-1.5 ${
            shuffle ? 'text-accent-text' : 'text-label-2 hover:text-label'
          }`}
        >
          ⇄
        </button>
        <button
          onClick={() => step(-1)}
          aria-label="Previous track"
          className="hit-44 press rounded-lg px-2 py-1.5 text-label-2 hover:text-label"
        >
          ⏮
        </button>
        <button
          onClick={toggle}
          aria-label={playing ? 'Pause' : 'Play'}
          className="press rounded-full bg-accent px-3.5 py-2 font-semibold text-on-accent"
        >
          {playing ? '⏸' : '▶'}
        </button>
        <button
          onClick={() => step(1)}
          aria-label="Next track"
          className="hit-44 press rounded-lg px-2 py-1.5 text-label-2 hover:text-label"
        >
          ⏭
        </button>
      </div>
    </div>
  );
}
