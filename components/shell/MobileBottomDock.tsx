"use client";

import { memo, useEffect, useRef, useState } from "react";
import { thumbUrl } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import { usePlaybackClock } from "@/lib/playback-clock";
import type { Song } from "../types";
import DevicePicker from "./DevicePicker";
import type { DeviceInfo } from "@/lib/use-active-device";

export type MobileTab = "home" | "library" | "add" | "search";

interface MobileBottomDockProps {
  activeTab: MobileTab;
  activeDownloads?: number;
  song?: Song;
  playing: boolean;
  devices: DeviceInfo[];
  activeId: string | null;
  deviceId: string;
  onTransferDevice: (id: string) => void;
  onSelectTab: (tab: MobileTab) => void;
  onOpenFullscreen: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev?: () => void;
}

/**
 * Isolated clock subscriber so 4Hz playback progress updates never re-render
 * the entire MobileBottomDock tree. Uses GPU scaleX instead of layout width.
 */
function MiniProgressLine({ fallbackDuration }: { fallbackDuration: number }) {
  const { progress, duration } = usePlaybackClock();
  const dur = duration || fallbackDuration || 0;
  const ratio = dur > 0 ? Math.min(1, Math.max(0, progress / dur)) : 0;
  if (ratio <= 0) return null;
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-x-4 bottom-[2px] h-[2px] overflow-hidden rounded-full bg-white/12"
    >
      <span
        className="block h-full w-full origin-left rounded-full bg-[var(--tint-text)]/85 transition-transform duration-300 ease-linear will-change-transform"
        style={{ transform: `scaleX(${ratio})` }}
      />
    </span>
  );
}

/**
 * iOS 26 Apple Music Liquid Glass Bottom Dock:
 * - Expanded (at top / scrolling up): Mini-Player Pill + 4-tab bar (Home · Library · Add · Search)
 * - Collapsed (scrolling down): 3-piece compact row [Active Tab Circle] [Mini-Player Pill] [Search Circle]
 * - Uses overlapping CSS Grid + pure transform/opacity (zero maxHeight layout jump, 60/120fps GPU composited)
 */
function MobileBottomDock({
  activeTab,
  activeDownloads = 0,
  song,
  playing,
  devices,
  activeId,
  deviceId,
  onTransferDevice,
  onSelectTab,
  onOpenFullscreen,
  onTogglePlay,
  onNext,
  onPrev,
}: MobileBottomDockProps) {
  const { t } = useLanguage();
  const [collapsed, setCollapsed] = useState(false);
  const lastScrollTopRef = useRef<WeakMap<EventTarget, number>>(new WeakMap());
  const accumDeltaRef = useRef(0);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    dx: number;
    locked: boolean;
    active: boolean;
    suppressedClick: boolean;
    el: HTMLElement | null;
  }>({
    startX: 0,
    startY: 0,
    dx: 0,
    locked: false,
    active: false,
    suppressedClick: false,
    el: null,
  });

  const onPillTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const el = e.currentTarget;
    el.style.transition = "none";
    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      dx: 0,
      locked: false,
      active: true,
      suppressedClick: false,
      el,
    };
  };

  const onPillTouchMove = (e: React.TouchEvent<HTMLButtonElement>) => {
    const s = swipeRef.current;
    if (!s.active || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - s.startX;
    const dy = touch.clientY - s.startY;
    if (!s.locked) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        s.active = false;
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.locked = true;
      } else {
        return;
      }
    }
    s.dx = dx;
    if (s.el) {
      s.el.style.transform = `translate3d(${Math.max(-44, Math.min(44, dx * 0.48))}px, 0, 0)`;
    }
  };

  const onPillTouchEnd = () => {
    const s = swipeRef.current;
    if (!s.active) return;
    s.active = false;
    if (s.el) {
      s.el.style.transition = "transform 260ms cubic-bezier(0.32, 0.72, 0, 1)";
      s.el.style.transform = "";
    }
    if (s.locked) {
      s.suppressedClick = true;
      window.setTimeout(() => {
        swipeRef.current.suppressedClick = false;
      }, 120);
      if (s.dx < -44) {
        onNext();
      } else if (s.dx > 44) {
        onPrev?.();
      }
    }
  };

  // Expand automatically when switching tabs
  useEffect(() => {
    setCollapsed(false);
    accumDeltaRef.current = 0;
  }, [activeTab]);

  // Listen to any scrollable container on the page (capture phase), ignoring iOS rubber-band bounce
  useEffect(() => {
    const onScroll = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.scrollHeight <= target.clientHeight + 28) return;
      if (target.closest("[role=dialog]")) return;

      const top = target.scrollTop;
      const maxScroll = target.scrollHeight - target.clientHeight;
      // Guard against iOS top/bottom rubber-band overscroll rebound
      if (top < 0 || top >= maxScroll - 6) return;

      const prev = lastScrollTopRef.current.get(target) ?? top;
      const delta = top - prev;
      lastScrollTopRef.current.set(target, top);

      if (top <= 32) {
        accumDeltaRef.current = 0;
        setCollapsed(false);
        return;
      }

      // Accumulate directional scroll so resting-finger micro-jitter never flickers
      if ((delta > 0 && accumDeltaRef.current < 0) || (delta < 0 && accumDeltaRef.current > 0)) {
        accumDeltaRef.current = 0;
      }
      accumDeltaRef.current += delta;

      if (accumDeltaRef.current > 20 && top > 68) {
        accumDeltaRef.current = 0;
        setCollapsed(true);
      } else if (accumDeltaRef.current < -16) {
        accumDeltaRef.current = 0;
        setCollapsed(false);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", onScroll, { capture: true });
  }, []);

  const tabs: Array<{ id: MobileTab; label: string; icon: (active: boolean) => React.ReactNode }> = [
    {
      id: "home",
      label: t("nav.home"),
      icon: (active) => (
        <svg className="size-5" viewBox="0 0 24 24" fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
        </svg>
      ),
    },
    {
      id: "library",
      label: t("nav.library"),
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
      label: t("nav.addShort"),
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
      label: t("nav.search"),
      icon: (active) => (
        <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? "2.4" : "1.9"} strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      ),
    },
  ];

  const activeTabObj = tabs.find((item) => item.id === activeTab) ?? tabs[0];

  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-0 z-40 grid w-full max-w-full grid-cols-[minmax(0,1fr)] items-end md:hidden"
      style={{
        paddingBottom: "max(10px, env(safe-area-inset-bottom))",
        paddingLeft: "max(12px, env(safe-area-inset-left))",
        paddingRight: "max(12px, env(safe-area-inset-right))",
      }}
    >
      {/* Collapsed 3-Piece Bar (when scrolled down) — anchored in same bottom grid cell */}
      <div
        className="col-start-1 row-start-1 flex w-full min-w-0 max-w-full items-center gap-2 self-end will-change-[transform,opacity]"
        style={{
          opacity: collapsed ? 1 : 0,
          transform: collapsed ? "translate3d(0, 0, 0) scale(1)" : "translate3d(0, 14px, 0) scale(0.95)",
          pointerEvents: collapsed ? "auto" : "none",
          transition: "opacity 240ms cubic-bezier(0.32, 0.72, 0, 1), transform 320ms cubic-bezier(0.32, 0.72, 0, 1)",
        }}
        aria-hidden={!collapsed}
      >
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          aria-label={t("nav.showTabs")}
          className="oto-glass press relative grid size-[52px] shrink-0 place-items-center rounded-full text-[var(--tint-text)]"
        >
          {activeTabObj.icon(true)}
          {activeDownloads > 0 && (
            <span
              className="absolute right-0 top-0 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[var(--tint)] px-1 text-[10px] font-bold leading-none text-white shadow-[0_2px_8px_rgba(250,45,72,0.55)]"
              aria-label={`${activeDownloads} active downloads`}
            >
              {activeDownloads > 9 ? "9+" : activeDownloads}
            </span>
          )}
        </button>

        {song ? (
          <div className="oto-glass relative flex h-[52px] min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-full pl-2 pr-2.5">
            <button
              type="button"
              onTouchStart={onPillTouchStart}
              onTouchMove={onPillTouchMove}
              onTouchEnd={onPillTouchEnd}
              onTouchCancel={onPillTouchEnd}
              onClick={() => {
                if (!swipeRef.current.suppressedClick) onOpenFullscreen();
              }}
              className="flex min-w-0 flex-1 items-center gap-2 text-left will-change-transform"
            >
              {song.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbUrl(song.coverUrl, 160)} alt="" decoding="async" className="size-9 shrink-0 rounded-[9px] object-cover" />
              ) : (
                <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-white/10 text-xs text-white/60">♪</span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-tight text-white">{song.title}</p>
                <p className="truncate text-[11px] leading-tight text-white/65">{song.artist}</p>
              </div>
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={playing ? t("player.pause") : t("player.play")}
              className="press grid size-9 shrink-0 place-items-center rounded-full text-white"
            >
              {playing ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="4" width="4.5" height="16" rx="1.2" />
                  <rect x="13.5" y="4" width="4.5" height="16" rx="1.2" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <polygon points="7 4 20 12 7 20 7 4" />
                </svg>
              )}
            </button>
            <MiniProgressLine fallbackDuration={song.duration} />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="oto-glass flex h-[52px] flex-1 items-center justify-center rounded-full text-[13px] font-semibold text-white/80"
          >
            {t("nav.showTabs")}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setCollapsed(false);
            onSelectTab("search");
          }}
          aria-label={t("nav.search")}
          className="oto-glass press grid size-[52px] shrink-0 place-items-center rounded-full text-white/90"
        >
          {tabs[3].icon(activeTab === "search")}
        </button>
      </div>

      {/* Expanded Full Stack (at top / scrolling up) — shares bottom grid cell */}
      <div
        className="col-start-1 row-start-1 flex w-full min-w-0 max-w-full flex-col gap-2 self-end will-change-[transform,opacity]"
        style={{
          opacity: collapsed ? 0 : 1,
          transform: collapsed ? "translate3d(0, 20px, 0) scale(0.96)" : "translate3d(0, 0, 0) scale(1)",
          pointerEvents: collapsed ? "none" : "auto",
          transition: "opacity 240ms cubic-bezier(0.32, 0.72, 0, 1), transform 320ms cubic-bezier(0.32, 0.72, 0, 1)",
        }}
        aria-hidden={collapsed}
      >
        {/* Floating Mini-Player Pill */}
        {song && (
          <div
            data-tour="mobile-player"
            className="oto-glass pointer-events-auto relative flex h-[54px] w-full min-w-0 max-w-full items-center gap-2.5 overflow-hidden rounded-full pl-2.5 pr-3"
          >
            <button
              type="button"
              onTouchStart={onPillTouchStart}
              onTouchMove={onPillTouchMove}
              onTouchEnd={onPillTouchEnd}
              onTouchCancel={onPillTouchEnd}
              onClick={() => {
                if (!swipeRef.current.suppressedClick) onOpenFullscreen();
              }}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left will-change-transform"
            >
              {song.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumbUrl(song.coverUrl, 160)} alt="" decoding="async" className="size-9 shrink-0 rounded-[9px] object-cover" />
              ) : (
                <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-white/10 text-sm text-white/60">♪</span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold leading-tight text-white">{song.title}</p>
                <p className="truncate text-[11px] leading-tight text-white/65">{song.artist}</p>
              </div>
            </button>

            {devices.length > 1 && (
              <DevicePicker
                devices={devices}
                activeId={activeId}
                deviceId={deviceId}
                onTransfer={onTransferDevice}
              />
            )}

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={playing ? t("player.pause") : t("player.play")}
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
              aria-label={t("player.next")}
              className="press grid size-9 shrink-0 place-items-center rounded-full text-white/90 hover:bg-white/10"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M13 5v14l9-7-9-7zM2 5v14l9-7-9-7z" />
              </svg>
            </button>

            <MiniProgressLine fallbackDuration={song.duration} />
          </div>
        )}

        {/* Floating Liquid Glass Bottom Tab Bar */}
        <nav
          aria-label="Mobile tabs"
          className="oto-glass pointer-events-auto grid h-[58px] w-full min-w-0 max-w-full grid-cols-4 items-center rounded-full px-2"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            const showBadge = tab.id === "add" && activeDownloads > 0;
            return (
              <button
                key={tab.id}
                type="button"
                data-tour={`mobile-${tab.id}`}
                onClick={() => onSelectTab(tab.id)}
                className={`press flex h-[46px] flex-col items-center justify-center gap-0.5 rounded-full transition-colors ${
                  active ? "bg-white/14 text-[var(--tint-text)]" : "text-white/75 hover:text-white"
                }`}
              >
                <span className="relative inline-flex">
                  {tab.icon(active)}
                  {showBadge && (
                    <span
                      className="absolute -right-2.5 -top-1 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[var(--tint)] px-1 text-[9px] font-bold leading-none text-white shadow-[0_2px_6px_rgba(250,45,72,0.55)]"
                      aria-label={`${activeDownloads} active downloads`}
                    >
                      <span className="absolute inset-0 animate-ping rounded-full bg-[var(--tint)] opacity-45" />
                      <span className="relative">{activeDownloads > 9 ? "9+" : activeDownloads}</span>
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-semibold leading-none">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default memo(MobileBottomDock);
