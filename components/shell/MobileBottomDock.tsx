"use client";

import type { Song } from "../types";

export type MobileTab = "home" | "library" | "add" | "search";

interface MobileBottomDockProps {
  activeTab: MobileTab;
  song?: Song;
  playing: boolean;
  onSelectTab: (tab: MobileTab) => void;
  onOpenFullscreen: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
}

/**
 * iOS 26 Apple Music Liquid Glass Bottom Stack:
 * 1. Floating Mini-Player Pill (cover + title + play/pause + next)
 * 2. Floating Liquid Glass Bottom Tab Bar (Home · Library · Add · Search)
 */
export default function MobileBottomDock({
  activeTab,
  song,
  playing,
  onSelectTab,
  onOpenFullscreen,
  onTogglePlay,
  onNext,
}: MobileBottomDockProps) {
  const tabs: Array<{ id: MobileTab; label: string; icon: (active: boolean) => React.ReactNode }> = [
    {
      id: "home",
      label: "Home",
      icon: (active) => (
        <svg className="size-5" viewBox="0 0 24 24" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
        </svg>
      ),
    },
    {
      id: "library",
      label: "Library",
      icon: (active) => (
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? "2.2" : "1.9"} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 17.5V5.5l11-2v12" />
          <circle cx="6.5" cy="17.5" r="2.5" fill={active ? "currentColor" : "none"} />
          <circle cx="17.5" cy="15.5" r="2.5" fill={active ? "currentColor" : "none"} />
        </svg>
      ),
    },
    {
      id: "add",
      label: "Add",
      icon: (active) => (
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? "2.3" : "1.9"} strokeLinecap="round">
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="8.2" x2="12" y2="15.8" />
          <line x1="8.2" y1="12" x2="15.8" y2="12" />
        </svg>
      ),
    },
    {
      id: "search",
      label: "Search",
      icon: (active) => (
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? "2.4" : "1.9"} strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      ),
    },
  ];

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col gap-2 px-3 pb-3 md:hidden"
      style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
    >
      {/* Floating Mini-Player Pill */}
      {song && (
        <div className="oto-glass pointer-events-auto flex h-[54px] items-center gap-2.5 rounded-full pl-2.5 pr-3">
          <button
            type="button"
            onClick={onOpenFullscreen}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            {song.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={song.coverUrl} alt="" className="size-9 shrink-0 rounded-[9px] object-cover" />
            ) : (
              <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-white/10 text-sm text-white/60">♪</span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold leading-tight text-white">{song.title}</p>
              <p className="truncate text-[11px] leading-tight text-white/65">{song.artist}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={playing ? "Pause" : "Play"}
            className="press grid size-9 shrink-0 place-items-center rounded-full text-white hover:bg-white/10"
          >
            {playing ? (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
              </svg>
            ) : (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                <polygon points="7 4 20 12 7 20 7 4" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next"
            className="press grid size-9 shrink-0 place-items-center rounded-full text-white/90 hover:bg-white/10"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M13 5v14l9-7-9-7zM2 5v14l9-7-9-7z" />
            </svg>
          </button>
        </div>
      )}

      {/* Floating Liquid Glass Bottom Tab Bar */}
      <nav
        aria-label="Mobile tabs"
        className="oto-glass pointer-events-auto grid h-[58px] grid-cols-4 items-center rounded-full px-2"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              className={`press flex h-[46px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                active ? "bg-white/12 text-[var(--tint-text)]" : "text-white/75 hover:text-white"
              }`}
            >
              {tab.icon(active)}
              <span className="text-[10px] font-semibold leading-none">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
