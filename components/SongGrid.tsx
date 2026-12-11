'use client';

import { useMemo, useState } from 'react';
import type { Song } from './types';
import { fmtTime } from '@/lib/client';
import { useLanguage } from '@/lib/i18n';

type SortKey = 'added' | 'title' | 'artist';

interface SongGridProps {
  songs: Song[];
  currentId?: string;
  onPlay: (song: Song) => void;
  onEdit: (song: Song) => void;
  onDelete: (song: Song) => void;
  onEnrich: (song: Song) => void;
}

/** Library grid — §6.3 responsive columns, §2.3 cascade entry. */
export default function SongGrid({ songs, currentId, onPlay, onEdit, onDelete, onEnrich }: SongGridProps) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('added');

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? songs.filter((s) => `${s.title} ${s.artist} ${s.album}`.toLowerCase().includes(needle))
      : songs;

    const sorted = [...filtered];
    if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'artist')
      sorted.sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
    else sorted.sort((a, b) => b.addedAt - a.addedAt);
    return sorted;
  }, [songs, query, sort]);

  return (
    <section aria-label="Library">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter library…"
          aria-label="Filter library"
          className="t-body min-w-0 flex-1 rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3.5 py-2 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          aria-label="Sort library"
          className="t-body rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)]"
        >
          <option value="added">{t("track.sortRecent")}</option>
          <option value="title">{t("track.sortTitle")}</option>
          <option value="artist">{t("track.sortArtist")}</option>
        </select>
        <span className="t-footnote tabular text-label-3">{visible.length} tracks</span>
      </div>

      {visible.length === 0 ? (
        <p className="t-body rounded-[var(--r-lg)] border border-dashed border-[var(--sep)] px-4 py-12 text-center text-label-3">
          {songs.length === 0 ? 'Library is empty. Download songs from Add or Search.' : 'No tracks match that filter.'}
        </p>
      ) : (
        <ul
          className="cascade grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5"
          role="list"
        >
          {visible.map((song, index) => {
            const active = song.id === currentId;
            return (
              <li
                key={song.id}
                style={{ ['--i' as string]: Math.min(index, 12) }}
                className={`group overflow-hidden rounded-[var(--r-lg)] border bg-surface transition-colors duration-[var(--dur-fast)] ${
                  active ? 'border-[var(--tint)]' : 'border-[var(--sep)] hover:border-[var(--sep-glass)]'
                }`}
              >
                <button
                  onClick={() => onPlay(song)}
                  className="relative block aspect-square w-full overflow-hidden bg-surface-2"
                  aria-label={`Play ${song.title} by ${song.artist}`}
                >
                  {song.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={song.coverUrl} alt="" loading="lazy" className="size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center text-3xl text-label-4">♪</span>
                  )}
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45 text-2xl opacity-0 transition-opacity duration-[var(--dur-fast)] group-hover:opacity-100"
                  >
                    ▶
                  </span>
                </button>

                <div className="p-3">
                  <p className="t-subheadline truncate font-semibold" title={song.title}>
                    {song.title}
                  </p>
                  <p className="t-caption truncate text-label-2" title={song.artist}>
                    {song.artist}
                  </p>
                  <p className="t-caption tabular mt-0.5 truncate text-label-3">
                    {song.album !== 'Unknown Album' ? song.album : '—'} · {fmtTime(song.duration)}
                  </p>

                  {/* §7.8: always visible for touch, revealed on hover for pointer */}
                  <div className="mt-2 flex gap-1 sm:opacity-0 sm:transition-opacity sm:duration-[var(--dur-fast)] sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <button
                      onClick={() => onEdit(song)}
                      className="press t-caption rounded-[var(--r-xs)] px-1.5 py-0.5 text-label-2 hover:bg-label-4 hover:text-label"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => onEnrich(song)}
                      className="press t-caption rounded-[var(--r-xs)] px-1.5 py-0.5 text-label-2 hover:bg-label-4 hover:text-label"
                    >
                      Enrich
                    </button>
                    <button
                      onClick={() => onDelete(song)}
                      className="press t-caption rounded-[var(--r-xs)] px-1.5 py-0.5 text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
