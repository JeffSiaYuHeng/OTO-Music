'use client';

import { memo, useMemo, useState } from 'react';
import { thumbUrl } from '@/lib/client';
import type { Song } from '../types';
import type { Group } from '@/src/library/collections';
import { filterGroups, groupByAlbum, groupByArtist } from '@/src/library/collections';

interface GroupGridProps {
  songs: Song[];
  mode: 'albums' | 'artists';
  onOpenGroup: (group: Group) => void;
}

/**
 * Album / artist grid. Apple Music uses a poster grid here; each tile opens the
 * group's track list, which is what makes the "Albums" and "Artists" sidebar
 * entries real rather than a renamed song list.
 */
function GroupGrid({ songs, mode, onOpenGroup }: GroupGridProps) {
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const all = mode === 'albums' ? groupByAlbum(songs) : groupByArtist(songs);
    return filterGroups(all, query);
  }, [songs, mode, query]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 px-6 pb-3" style={{ paddingTop: 'max(var(--space-4), env(safe-area-inset-top))' }}>
        <h1 className="t-title-1 mb-2 font-bold">{mode === 'albums' ? 'Albums' : 'Artists'}</h1>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={mode === 'albums' ? 'Search albums' : 'Search artists'}
          aria-label={mode === 'albums' ? 'Search albums' : 'Search artists'}
          className="t-subheadline w-full max-w-sm rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-1.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
        />
        <p className="t-caption tabular mt-2 text-label-3">
          {groups.length} {mode === 'albums' ? 'albums' : 'artists'}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-6 pb-6">
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 pb-32 md:pb-24" role="list">
          {groups.map((group) => (
            <li key={group.key} style={{ contentVisibility: 'auto', containIntrinsicSize: '180px 230px' }}>
              <button
                onClick={() => onOpenGroup(group)}
                className="group block w-full text-left"
                aria-label={`Open ${group.name} — ${group.detail}`}
              >
                <div className="relative aspect-square overflow-hidden rounded-[var(--r-md)] bg-surface-2">
                  {group.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(group.coverUrl, 320)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span className="grid size-full place-items-center text-3xl text-label-4">♪</span>
                  )}
                </div>
                <p className="t-subheadline mt-2 truncate font-medium" title={group.name}>
                  {group.name}
                </p>
                <p className="t-caption truncate text-label-3">{group.detail}</p>
              </button>
            </li>
          ))}
        </ul>

        {groups.length === 0 && (
          <p className="t-body py-12 text-center text-label-3">Nothing matches that search.</p>
        )}
      </div>
    </div>
  );
}

export default memo(GroupGrid);
