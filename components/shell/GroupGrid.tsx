'use client';

import { memo, useDeferredValue, useMemo, useState } from 'react';
import { thumbUrl } from '@/lib/client';
import { useLanguage } from '@/lib/i18n';
import TiltCover from './TiltCover';
import type { Song } from '../types';
import type { Group } from '@/src/library/collections';
import { filterGroups, groupByAlbum, groupByArtist } from '@/src/library/collections';

interface GroupGridProps {
  songs: Song[];
  mode: 'albums' | 'artists';
  onOpenGroup: (group: Group) => void;
  onBack?: () => void;
}

/**
 * Album / artist grid. Apple Music uses a poster grid here; each tile opens the
 * group's track list, which is what makes the "Albums" and "Artists" sidebar
 * entries real rather than a renamed song list.
 */
function GroupGrid({ songs, mode, onOpenGroup, onBack }: GroupGridProps) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const groups = useMemo(() => {
    const all = mode === 'albums' ? groupByAlbum(songs) : groupByArtist(songs);
    return filterGroups(all, deferredQuery);
  }, [songs, mode, deferredQuery]);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="shrink-0 px-4 pb-3 md:px-6" style={{ paddingTop: 'calc(env(safe-area-inset-top) + var(--space-4))' }}>
        <div className="mb-2.5 flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Library"
              className="press grid size-[40px] shrink-0 place-items-center rounded-full border border-white/[0.14] bg-white/[0.08] text-white/90 hover:bg-white/[0.14] md:hidden"
            >
              <svg className="size-[19px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
          )}
          <h1 className="t-title-1 font-bold">{mode === 'albums' ? t("nav.albums") : t("nav.artists")}</h1>
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={mode === 'albums' ? t("nav.albums") : t("nav.artists")}
          aria-label={mode === 'albums' ? 'Search albums' : 'Search artists'}
          className="t-subheadline w-full max-w-sm rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-3 py-1.5 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
        />
        <p className="t-caption tabular mt-2 text-label-3">
          {mode === 'albums'
            ? t("group.albumsCount", { count: groups.length })
            : t("group.artistsCount", { count: groups.length })}
        </p>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-4 pb-6 md:px-6">
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 pb-32 md:pb-24" role="list">
          {groups.map((group) => (
            <li key={group.key} style={{ contentVisibility: 'auto', containIntrinsicSize: '180px 230px' }}>
              <button
                onClick={() => onOpenGroup(group)}
                className="group block w-full text-left"
                aria-label={`Open ${group.name} — ${group.detail}`}
              >
                <TiltCover
                  hoverScale={1.06}
                  maxTilt={7}
                  className="aspect-square overflow-hidden rounded-[var(--r-md)] bg-surface-2 shadow-[0_8px_22px_rgba(0,0,0,0.28)]"
                >
                  {group.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl(group.coverUrl, 320)}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  ) : (
                    <span className="grid size-full place-items-center text-3xl text-label-4">♪</span>
                  )}
                </TiltCover>
                <p className="t-subheadline mt-2 truncate font-medium" title={group.name}>
                  {group.name}
                </p>
                <p className="t-caption truncate text-label-3">{group.detail}</p>
              </button>
            </li>
          ))}
        </ul>

        {groups.length === 0 && (
          <p className="t-body py-12 text-center text-label-3">{t("group.noMatch")}</p>
        )}
      </div>
    </div>
  );
}

export default memo(GroupGrid);
