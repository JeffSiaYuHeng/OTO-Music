"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  BookOpen,
  CloudArrowDown,
  Devices,
  Keyboard,
  MagnifyingGlass,
  MusicNotesPlus,
  Queue,
  X,
} from "@phosphor-icons/react";
import { useLanguage } from "@/lib/i18n";

interface UserGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export default function UserGuideModal({ open, onClose }: UserGuideModalProps) {
  const { lang } = useLanguage();
  const zh = lang === "zh";

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  const sections = zh
    ? [
        {
          icon: MagnifyingGlass,
          color: "bg-sky-500/15 text-sky-400",
          title: "搜索资料库",
          desc: "顶部「搜索」专注于快速查找您个人资料库中的歌曲、专辑与艺人。",
        },
        {
          icon: MusicNotesPlus,
          color: "bg-[color-mix(in_srgb,var(--tint)_18%,transparent)] text-[var(--tint-text)]",
          title: "添加音乐",
          desc: "想添加新歌？前往左侧「添加音乐」，支持在线搜歌试听或粘贴 YouTube / SoundCloud 链接入库。",
        },
        {
          icon: Queue,
          color: "bg-violet-500/15 text-violet-400",
          title: "歌词跳转与待播清单",
          desc: "在全屏播放器中点击任意歌词即可跳转播放进度；右侧面板可随时调整待播队列顺序。",
        },
        {
          icon: Devices,
          color: "bg-amber-500/15 text-amber-400",
          title: "多设备切换 (Connect)",
          desc: "通过底部设备选择器，在手机、电脑浏览器或 PWA 之间无缝接力控制播放。",
        },
        {
          icon: CloudArrowDown,
          color: "bg-emerald-500/15 text-emerald-400",
          title: "离线缓存与 PWA 安装",
          desc: "在「账号与设置」中开启边听边存，也可将 OTO Music 安装为桌面或手机独立应用。",
        },
      ]
    : [
        {
          icon: MagnifyingGlass,
          color: "bg-sky-500/15 text-sky-400",
          title: "Search Your Library",
          desc: "The top Search view focuses on finding songs, albums, and artists already in your library.",
        },
        {
          icon: MusicNotesPlus,
          color: "bg-[color-mix(in_srgb,var(--tint)_18%,transparent)] text-[var(--tint-text)]",
          title: "Add New Music",
          desc: "Go to Add Music in the sidebar to search online catalogs, preview tracks, or paste YouTube / SoundCloud links.",
        },
        {
          icon: Queue,
          color: "bg-violet-500/15 text-violet-400",
          title: "Synced Lyrics & Queue",
          desc: "Tap any synced lyric line in the Fullscreen Player to jump right to that moment, or reorder the Up Next queue.",
        },
        {
          icon: Devices,
          color: "bg-amber-500/15 text-amber-400",
          title: "Multi-Device Connect",
          desc: "Use the bottom Device Picker to hand off or remotely control playback across your signed-in devices.",
        },
        {
          icon: CloudArrowDown,
          color: "bg-emerald-500/15 text-emerald-400",
          title: "Offline Cache & PWA",
          desc: "Enable auto-cache in Settings for offline playback, or install OTO Music as a standalone app.",
        },
      ];

  const shortcuts = zh
    ? [
        ["Space", "播放 / 暂停"],
        ["← / →", "快退 / 快进"],
        ["/ · ⌘K", "搜索资料库"],
        ["L / Q", "歌词 / 待播队列"],
        ["F", "全屏播放器"],
        ["[", "收起 / 展开侧边栏"],
      ]
    : [
        ["Space", "Play / Pause"],
        ["← / →", "Seek ±5s"],
        ["/ · ⌘K", "Search Library"],
        ["L / Q", "Lyrics / Queue"],
        ["F", "Fullscreen Player"],
        ["[", "Toggle Sidebar"],
      ];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={zh ? "OTO Music 使用指南" : "OTO Music User Guide"}
      onClick={onClose}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-md"
      style={{ animation: "oto-fade-in 180ms ease-out both" }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[86vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[24px] border border-white/[0.12] bg-[#161619]/95 text-white shadow-[0_28px_80px_rgba(0,0,0,0.72)]"
        style={{ animation: "oto-menu-in 240ms cubic-bezier(0.32, 0.72, 0, 1) both" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-[color-mix(in_srgb,var(--tint)_18%,transparent)] text-[var(--tint-text)]">
              <BookOpen weight="light" className="size-[19px]" aria-hidden />
            </div>
            <div>
              <h2 className="text-[16px] font-bold tracking-tight">
                {zh ? "OTO Music 使用指南" : "OTO Music Guide"}
              </h2>
              <p className="text-[12px] text-white/50">
                {zh ? "私享音乐库 · 快速上手与功能说明" : "Quick intro & feature overview"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={zh ? "关闭指南" : "Close guide"}
            className="press grid size-8 place-items-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X weight="light" className="size-[18px]" aria-hidden />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto scrollbar-thin px-6 py-5">
          {sections.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-3.5 rounded-[16px] border border-white/[0.06] bg-white/[0.03] p-3.5"
              >
                <div className={`grid size-9 shrink-0 place-items-center rounded-[10px] ${item.color}`}>
                  <Icon weight="light" className="size-[18px]" aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-[13.5px] font-semibold text-white">{item.title}</h3>
                  <p className="mt-0.5 text-[12.5px] leading-relaxed text-white/60">{item.desc}</p>
                </div>
              </div>
            );
          })}

          <div className="rounded-[16px] border border-white/[0.06] bg-white/[0.03] p-3.5">
            <div className="mb-2.5 flex items-center gap-2 text-[12.5px] font-semibold text-white/85">
              <Keyboard weight="light" className="size-4 text-white/65" aria-hidden />
              <span>{zh ? "桌面快捷键" : "Desktop Shortcuts"}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {shortcuts.map(([key, label]) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-[10px] bg-white/[0.04] px-2.5 py-1.5"
                >
                  <span className="truncate text-[11.5px] text-white/65">{label}</span>
                  <kbd className="shrink-0 rounded border border-white/15 bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white/90">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.08] px-6 py-3">
          <span className="text-[11.5px] text-white/40">OTO Music</span>
          <button
            type="button"
            onClick={onClose}
            className="press rounded-full bg-[var(--tint)] px-4 py-1.5 text-[12.5px] font-semibold text-white hover:brightness-110"
          >
            {zh ? "知道了" : "Got it"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
