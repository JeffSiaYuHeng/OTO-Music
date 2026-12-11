"use client";

import { useEffect } from "react";
import { useLanguage } from "@/lib/i18n";
import { usePwaInstall } from "@/lib/pwa-install";

export default function PwaInstallSheet() {
  const { t } = useLanguage();
  const { guideOpen, closeGuide, platform } = usePwaInstall();

  useEffect(() => {
    if (!guideOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeGuide();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [guideOpen, closeGuide]);

  if (!guideOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("pwa.guideTitle")}
      onClick={closeGuide}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-[26px] border border-white/15 bg-[#1c1c1e] p-5 text-white shadow-2xl sm:rounded-[22px]"
        style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
      >
        <div aria-hidden className="mx-auto mb-4 h-1 w-9 rounded-full bg-white/25 sm:hidden" />

        <div className="flex items-center gap-3.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/icons/icon-192.png"
            alt="OTO Music"
            className="size-13 shrink-0 rounded-[13px] border border-white/12 shadow-md"
          />
          <div className="min-w-0 flex-1">
            <h2 className="text-[18px] font-bold leading-tight text-white">{t("pwa.guideTitle")}</h2>
            <p className="mt-0.5 text-[12.5px] leading-snug text-white/60">{t("pwa.guideSubtitle")}</p>
          </div>
          <button
            type="button"
            onClick={closeGuide}
            aria-label="Close"
            className="press grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-white/75 hover:bg-white/16 hover:text-white"
          >
            ✕
          </button>
        </div>

        <ol className="mt-5 space-y-3">
          {platform === "ios" ? (
            <>
              <li className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--tint)]/18 text-[var(--tint-text)]">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                    <polyline points="16 6 12 2 8 6" />
                    <line x1="12" y1="2" x2="12" y2="15" />
                  </svg>
                </span>
                <p className="text-[13.5px] leading-snug text-white/90">
                  <span className="mr-1.5 font-bold text-[var(--tint-text)]">1.</span>
                  {t("pwa.iosStep1")}
                </p>
              </li>
              <li className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--tint)]/18 text-[var(--tint-text)]">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="4" />
                    <line x1="12" y1="8" x2="12" y2="16" />
                    <line x1="8" y1="12" x2="16" y2="12" />
                  </svg>
                </span>
                <p className="text-[13.5px] leading-snug text-white/90">
                  <span className="mr-1.5 font-bold text-[var(--tint-text)]">2.</span>
                  {t("pwa.iosStep2")}
                </p>
              </li>
              <li className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--tint)]/18 text-[var(--tint-text)]">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </span>
                <p className="text-[13.5px] leading-snug text-white/90">
                  <span className="mr-1.5 font-bold text-[var(--tint-text)]">3.</span>
                  {t("pwa.iosStep3")}
                </p>
              </li>
            </>
          ) : platform === "macos-safari" ? (
            <>
              <li className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--tint)]/20 text-xs font-bold text-[var(--tint-text)]">1</span>
                <p className="text-[13.5px] leading-snug text-white/90">{t("pwa.macStep1")}</p>
              </li>
              <li className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--tint)]/20 text-xs font-bold text-[var(--tint-text)]">2</span>
                <p className="text-[13.5px] leading-snug text-white/90">{t("pwa.macStep2")}</p>
              </li>
            </>
          ) : (
            <>
              <li className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--tint)]/20 text-xs font-bold text-[var(--tint-text)]">1</span>
                <p className="text-[13.5px] leading-snug text-white/90">{t("pwa.desktopStep1")}</p>
              </li>
              <li className="flex items-center gap-3 rounded-2xl border border-white/[0.09] bg-white/[0.04] px-3.5 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--tint)]/20 text-xs font-bold text-[var(--tint-text)]">2</span>
                <p className="text-[13.5px] leading-snug text-white/90">{t("pwa.desktopStep2")}</p>
              </li>
            </>
          )}
        </ol>

        <button
          type="button"
          onClick={closeGuide}
          className="press mt-5 w-full rounded-full bg-[var(--tint)] py-2.5 text-[14px] font-semibold text-white shadow-sm hover:brightness-110"
        >
          {t("pwa.gotIt")}
        </button>
      </div>
    </div>
  );
}
