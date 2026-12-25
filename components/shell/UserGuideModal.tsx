"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  GearSix,
  MagnifyingGlass,
  MusicNotes,
  MusicNotesPlus,
  PlayCircle,
  X,
} from "@phosphor-icons/react";
import { useLanguage } from "@/lib/i18n";
import type { LibraryView } from "./Sidebar";

interface UserGuideModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: LibraryView) => void;
  onOpenDownload: () => void;
}

interface TourStep {
  id: string;
  selectors: string[];
  icon: typeof MagnifyingGlass;
  color: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  actionLabelZh?: string;
  actionLabelEn?: string;
  runAction?: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleRect(selectors: string[]): SpotlightRect | null {
  if (typeof document === "undefined") return null;
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { top: r.top, left: r.left, width: r.width, height: r.height };
    }
  }
  return null;
}

export default function UserGuideModal({
  open,
  onClose,
  onNavigate,
  onOpenDownload,
}: UserGuideModalProps) {
  const { lang } = useLanguage();
  const zh = lang === "zh";
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ w: 1280, h: 800 });
  const autoNavigatedAccountRef = useRef(false);

  const steps: TourStep[] = useMemo(
    () => [
      {
        id: "search",
        selectors: ['[data-tour="sidebar-search"]', '[data-tour="mobile-search"]'],
        icon: MagnifyingGlass,
        color: "bg-sky-500/20 text-sky-400",
        titleZh: "搜索你的资料库",
        titleEn: "Search Your Library",
        descZh: "这里的「搜索」专注于快速查找你个人资料库里已有的歌曲、专辑和艺人。",
        descEn: "Use Search to quickly find songs, albums, and artists already in your library.",
        actionLabelZh: "前往搜索",
        actionLabelEn: "Open Search",
        runAction: () => {
          onClose();
          onNavigate("search");
        },
      },
      {
        id: "add",
        selectors: ['[data-tour="sidebar-add"]', '[data-tour="mobile-add"]'],
        icon: MusicNotesPlus,
        color: "bg-[color-mix(in_srgb,var(--tint)_22%,transparent)] text-[var(--tint-text)]",
        titleZh: "添加新音乐",
        titleEn: "Add New Music",
        descZh: "想要导入新歌？点这里进入「添加音乐」，支持在线搜歌试听或粘贴 YouTube / SoundCloud 链接。",
        descEn: "Want new tracks? Go to Add Music to search online catalogs, preview, or paste YouTube / SoundCloud links.",
        actionLabelZh: "前往添加音乐",
        actionLabelEn: "Open Add Music",
        runAction: () => {
          onClose();
          onOpenDownload();
        },
      },
      {
        id: "library",
        selectors: ['[data-tour="sidebar-library"]', '[data-tour="mobile-library"]'],
        icon: MusicNotes,
        color: "bg-violet-500/20 text-violet-400",
        titleZh: "个人资料库与歌单",
        titleEn: "Library & Playlists",
        descZh: "这里收纳了你的最爱歌曲、离线缓存、专辑、艺人以及自定义播放列表。",
        descEn: "Browse your Favourite Songs, offline downloads, albums, artists, and custom playlists here.",
        actionLabelZh: "查看歌曲库",
        actionLabelEn: "Browse Songs",
        runAction: () => {
          onClose();
          onNavigate("songs");
        },
      },
      {
        id: "player",
        selectors: ['[data-tour="playbar-controls"]', '[data-tour="mobile-player"]', '[data-tour="mobile-home"]'],
        icon: PlayCircle,
        color: "bg-emerald-500/20 text-emerald-400",
        titleZh: "播放控制、歌词与多设备",
        titleEn: "Player, Lyrics & Devices",
        descZh: "播放栏支持切换音轨、调节音量、查看同步歌词（点击歌词可跳转进度），以及通过底部设备图标在多设备间无缝接力。",
        descEn: "Control playback, expand the volume slider, tap synced lyrics to seek, or switch output devices seamlessly.",
        actionLabelZh: "回到主页",
        actionLabelEn: "Go to Home",
        runAction: () => {
          onClose();
          onNavigate("home");
        },
      },
      {
        id: "settings",
        selectors: ['[data-tour="sidebar-account"]', '[data-tour="settings-preferences"]'],
        icon: GearSix,
        color: "bg-amber-500/20 text-amber-400",
        titleZh: "账号、离线缓存与快捷键",
        titleEn: "Settings, Offline & Shortcuts",
        descZh: "在设置中可以开启边听边存、切换中英文、配置 Crossfade、安装为桌面/手机 PWA 应用，或查看桌面快捷键。",
        descEn: "Manage auto-caching, language, Crossfade, PWA app installation, and desktop keyboard shortcuts.",
        actionLabelZh: "打开设置",
        actionLabelEn: "Open Settings",
        runAction: () => {
          autoNavigatedAccountRef.current = false;
          onClose();
          onNavigate("account");
        },
      },
    ],
    [onClose, onNavigate, onOpenDownload],
  );

  const currentStep = steps[stepIdx] ?? steps[0];

  const syncTarget = useCallback(() => {
    if (!open) return;
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    setRect(findVisibleRect(currentStep.selectors));
  }, [open, currentStep]);

  useEffect(() => {
    if (!open) {
      if (autoNavigatedAccountRef.current) {
        autoNavigatedAccountRef.current = false;
        onNavigate("home");
      }
      setStepIdx(0);
      return;
    }

    const mobile = window.innerWidth < 768;
    let t1: number | undefined;
    let t2: number | undefined;

    if (mobile && currentStep.id === "settings") {
      autoNavigatedAccountRef.current = true;
      onNavigate("account");
      t1 = window.setTimeout(syncTarget, 80);
      t2 = window.setTimeout(syncTarget, 260);
    } else if (mobile && autoNavigatedAccountRef.current) {
      autoNavigatedAccountRef.current = false;
      onNavigate("home");
      t1 = window.setTimeout(syncTarget, 60);
    }

    syncTarget();
    const raf = window.requestAnimationFrame(syncTarget);
    window.addEventListener("resize", syncTarget);
    window.addEventListener("scroll", syncTarget, true);
    return () => {
      if (t1) window.clearTimeout(t1);
      if (t2) window.clearTimeout(t2);
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", syncTarget);
      window.removeEventListener("scroll", syncTarget, true);
    };
  }, [open, currentStep, onNavigate, syncTarget]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setStepIdx((i) => Math.min(steps.length - 1, i + 1));
      else if (e.key === "ArrowLeft") setStepIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, steps.length]);

  if (!open || typeof document === "undefined") return null;

  const pad = 6;
  const isMobile = viewport.w < 768;
  const cardWidth = isMobile ? Math.min(380, viewport.w - 32) : 348;

  // Compute smart card position so it never clips off-screen on desktop or mobile
  const cardStyle: CSSProperties = (() => {
    if (!rect) {
      return {
        top: "50%",
        left: "50%",
        width: cardWidth,
        transform: "translate(-50%, -50%)",
      };
    }

    // Mobile: always center card horizontally with symmetric 16px margins
    if (isMobile) {
      const left = Math.round((viewport.w - cardWidth) / 2);
      if (rect.top > viewport.h * 0.5) {
        const bottom = Math.max(16, viewport.h - rect.top + 18);
        return { bottom, left, width: cardWidth };
      }
      const top = Math.min(rect.top + rect.height + 18, viewport.h - 280);
      return { top, left, width: cardWidth };
    }

    // Desktop sidebar target (left side) -> place card to the right of sidebar
    if (rect.left < 280 && rect.width < 280) {
      const left = Math.min(rect.left + rect.width + 18, viewport.w - cardWidth - 16);
      const top = Math.max(16, Math.min(rect.top - 8, viewport.h - 270));
      return { top, left, width: cardWidth };
    }

    // Desktop bottom target (PlayBar) -> place card above target
    if (rect.top > viewport.h * 0.55) {
      const bottom = Math.max(16, viewport.h - rect.top + 18);
      const idealLeft = rect.left + rect.width / 2 - cardWidth / 2;
      const left = Math.max(16, Math.min(idealLeft, viewport.w - cardWidth - 16));
      return { bottom, left, width: cardWidth };
    }

    // Top target -> place card below target
    const top = Math.min(rect.top + rect.height + 18, viewport.h - 260);
    const idealLeft = rect.left + rect.width / 2 - cardWidth / 2;
    const left = Math.max(16, Math.min(idealLeft, viewport.w - cardWidth - 16));
    return { top, left, width: cardWidth };
  })();

  const Icon = currentStep.icon;
  const isLast = stepIdx === steps.length - 1;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={zh ? "OTO Music 交互式导览" : "OTO Music Interactive Tour"}
      className="fixed inset-0 z-[130]"
    >
      {/* Clickable backdrop (when no spotlight rect, darkens full screen; with rect, spotlight box-shadow handles the dimming) */}
      <div
        onClick={onClose}
        className={`absolute inset-0 transition-colors duration-300 ${rect ? "bg-transparent" : "bg-black/72 backdrop-blur-[2px]"}`}
      />

      {/* Gliding spotlight ring around the target UI area */}
      {rect && (
        <div
          aria-hidden
          onClick={onClose}
          className="pointer-events-none fixed rounded-[14px] border-[1.5px] border-[var(--tint)]"
          style={{
            top: Math.max(4, rect.top - pad),
            left: Math.max(4, rect.left - pad),
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            boxShadow:
              "0 0 0 9999px rgba(0, 0, 0, 0.72), 0 0 28px color-mix(in srgb, var(--tint) 38%, transparent)",
            transition: "all 380ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      )}

      {/* Floating Frosted Tooltip Card */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          ...cardStyle,
          transition: "top 340ms cubic-bezier(0.22, 1, 0.36, 1), left 340ms cubic-bezier(0.22, 1, 0.36, 1), bottom 340ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className="fixed z-10 overflow-hidden rounded-[22px] border border-white/[0.14] bg-[#18181b]/95 p-4 text-white shadow-[0_24px_64px_rgba(0,0,0,0.75)] backdrop-blur-2xl"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className={`grid size-9 shrink-0 place-items-center rounded-[11px] ${currentStep.color}`}>
              <Icon weight="light" className="size-[19px]" aria-hidden />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2 py-0.5 text-[10px] font-semibold text-white/70">
                  <Compass weight="fill" className="size-3 text-[var(--tint-text)]" aria-hidden />
                  <span>
                    {stepIdx + 1} / {steps.length}
                  </span>
                </span>
              </div>
              <h3 className="mt-1 text-[15px] font-bold tracking-tight">
                {zh ? currentStep.titleZh : currentStep.titleEn}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={zh ? "关闭导览" : "Close tour"}
            className="press grid size-7 shrink-0 place-items-center rounded-full text-white/55 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X weight="light" className="size-4" aria-hidden />
          </button>
        </div>

        <p className="mt-2.5 text-[13px] leading-relaxed text-white/70">
          {zh ? currentStep.descZh : currentStep.descEn}
        </p>

        {/* Direct Entry Point button to jump straight to that feature */}
        {currentStep.runAction && (
          <button
            type="button"
            onClick={currentStep.runAction}
            className="press mt-3 inline-flex w-full items-center justify-between rounded-[12px] border border-white/[0.1] bg-white/[0.06] px-3.5 py-2 text-[12.5px] font-semibold text-white transition-colors hover:border-white/[0.2] hover:bg-white/[0.12]"
          >
            <span>{zh ? currentStep.actionLabelZh : currentStep.actionLabelEn}</span>
            <ArrowRight weight="bold" className="size-3.5 text-[var(--tint-text)]" aria-hidden />
          </button>
        )}

        {/* Step dots + Prev/Next controls */}
        <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.08] pt-3">
          <div className="flex items-center gap-1.5">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Step ${idx + 1}`}
                onClick={() => setStepIdx(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  idx === stepIdx ? "w-5 bg-[var(--tint)]" : "w-1.5 bg-white/25 hover:bg-white/45"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="press inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-[12px] font-medium text-white/80 hover:bg-white/[0.12]"
              >
                <ArrowLeft weight="bold" className="size-3" aria-hidden />
                <span>{zh ? "上一步" : "Back"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) onClose();
                else setStepIdx((i) => Math.min(steps.length - 1, i + 1));
              }}
              className="press inline-flex items-center gap-1 rounded-full bg-[var(--tint)] px-3.5 py-1 text-[12px] font-semibold text-white hover:brightness-110"
            >
              <span>{isLast ? (zh ? "完成" : "Done") : zh ? "下一步" : "Next"}</span>
              {!isLast && <ArrowRight weight="bold" className="size-3" aria-hidden />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
