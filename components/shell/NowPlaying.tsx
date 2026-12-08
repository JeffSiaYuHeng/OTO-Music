'use client';

import type { Song } from '../types';
import { fmtTime } from '@/lib/client';

interface NowPlayingProps {
  song?: Song;
  playing: boolean;
  progress: number;
  duration: number;
  onSeek: (seconds: number) => void;
  onToggle: () => void;
  onNext: () => void;
  onPrev: () => void;
}

/**
 * Right-hand pane. Apple Music shows large artwork plus either lyrics or
 * "Up Next". There is no lyrics source, so this pane carries the artwork, the
 * current track's metadata and the queue — everything that is actually known.
 */
export default function NowPlaying({
  song,
  playing,
  progress,
  duration,
  onSeek,
  onToggle,
  onNext,
  onPrev,
}: NowPlayingProps) {
  if (!song) {
    return (
      <aside
        className="hidden w-[340px] shrink-0 items-center justify-center border-l border-[var(--sep)] xl:flex"
        aria-label="Now playing"
      >
        <p className="t-subheadline px-8 text-center text-label-3">Play a song to see it here.</p>
      </aside>
    );
  }

  return (
    <aside
      className="hidden w-[340px] shrink-0 flex-col overflow-hidden border-l border-[var(--sep)] xl:flex"
      aria-label="Now playing"
    >
      <div className="flex-1 overflow-y-auto scrollbar-thin px-6" style={{ paddingTop: 'max(var(--space-6), env(safe-area-inset-top))' }}>
        <div className="mx-auto w-full max-w-[292px]">
          {song.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={song.coverUrl}
              alt={`${song.album} cover`}
              className="aspect-square w-full rounded-[var(--r-lg)] object-cover shadow-[0_18px_44px_rgb(0_0_0/0.55)]"
            />
          ) : (
            <div className="grid aspect-square w-full place-items-center rounded-[var(--r-lg)] bg-surface-2 text-4xl text-label-4">
              ♪
            </div>
          )}

          <h2 className="t-title-3 mt-5 truncate font-semibold">{song.title}</h2>
          <p className="t-subheadline truncate text-accent-text">{song.artist}</p>
          <p className="t-caption truncate text-label-3">
            {song.album !== 'Unknown Album' ? song.album : 'Unknown Album'}
            {song.year ? ` · ${song.year}` : ''}
          </p>

          <div className="mt-4 space-y-1">
            <div
              role="slider"
              tabIndex={0}
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(progress)}
              className="h-1 cursor-pointer rounded-full bg-label-4"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                onSeek(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * duration);
              }}
            >
              <div
                className="h-full rounded-full bg-label"
                style={{ width: `${duration ? Math.min(100, (progress / duration) * 100) : 0}%` }}
              />
            </div>
            <div className="t-caption tabular flex justify-between text-label-3">
              <span>{fmtTime(progress)}</span>
              <span>-{fmtTime(Math.max(0, duration - progress))}</span>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-center gap-5">
            <button onClick={onPrev} aria-label="Previous" className="press text-xl text-label-2 hover:text-label">
              ⏮
            </button>
            <button
              onClick={onToggle}
              aria-label={playing ? 'Pause' : 'Play'}
              className="press grid size-11 place-items-center rounded-full bg-label text-xl text-[var(--bg-base)]"
            >
              {playing ? '❚❚' : '▶'}
            </button>
            <button onClick={onNext} aria-label="Next" className="press text-xl text-label-2 hover:text-label">
              ⏭
            </button>
          </div>

          <dl className="mt-6 space-y-1.5 border-t border-[var(--sep)] pt-4">
            {song.genre && <Detail label="Genre" value={song.genre} />}
            {song.trackNumber && (
              <Detail
                label="Track"
                value={song.totalTracks ? `${song.trackNumber} of ${song.totalTracks}` : String(song.trackNumber)}
              />
            )}
            {song.bitrate && <Detail label="Bitrate" value={`${Math.round(song.bitrate / 1000)} kbps`} />}
          </dl>
        </div>
      </div>
    </aside>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="t-caption text-label-3">{label}</dt>
      <dd className="t-caption truncate text-label-2">{value}</dd>
    </div>
  );
}
