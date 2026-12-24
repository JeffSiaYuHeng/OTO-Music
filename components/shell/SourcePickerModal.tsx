"use client";

import { useEffect, useRef, useState } from "react";
import { api, fmtTime, getAccessKey } from "@/lib/client";
import { useLanguage } from "@/lib/i18n";
import type { DownloadCandidate } from "@/src/core/types";

interface SourcePickerModalProps {
  title: string;
  query: string;
  expectedDuration?: number;
  initialCandidates?: DownloadCandidate[];
  onSelect: (candidate: DownloadCandidate) => void | Promise<void>;
  onClose: () => void;
}

export default function SourcePickerModal({
  title,
  query,
  expectedDuration,
  initialCandidates,
  onSelect,
  onClose,
}: SourcePickerModalProps) {
  const { t } = useLanguage();
  const [candidates, setCandidates] = useState<DownloadCandidate[]>(initialCandidates ?? []);
  const [loading, setLoading] = useState(!initialCandidates || initialCandidates.length === 0);
  const [pickingUrl, setPickingUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
        audioRef.current = null;
      }
    };
  }, []);

  function togglePreview(url: string) {
    if (previewUrl === url) {
      audioRef.current?.pause();
      setPreviewUrl(null);
      setPreviewLoading(false);
      return;
    }
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.preload = "none";
      audioRef.current.addEventListener("playing", () => setPreviewLoading(false));
      audioRef.current.addEventListener("ended", () => {
        setPreviewUrl(null);
        setPreviewLoading(false);
      });
      audioRef.current.addEventListener("error", () => {
        setPreviewUrl(null);
        setPreviewLoading(false);
      });
    }
    const key = getAccessKey();
    const params = new URLSearchParams({ url });
    if (key) params.set("key", key);
    setPreviewUrl(url);
    setPreviewLoading(true);
    audioRef.current.src = `/api/candidates/preview?${params.toString()}`;
    void audioRef.current.play().catch(() => {
      setPreviewUrl(null);
      setPreviewLoading(false);
    });
  }

  useEffect(() => {
    if (initialCandidates && initialCandidates.length > 0) {
      setCandidates(initialCandidates);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ q: query });
    if (expectedDuration && expectedDuration > 0) {
      params.set("duration", String(Math.round(expectedDuration)));
    }
    void api<{ query: string; candidates: DownloadCandidate[] }>(`/api/candidates?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setCandidates(res.candidates ?? []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load sources");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, expectedDuration, initialCandidates]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handlePick(c: DownloadCandidate) {
    if (pickingUrl) return;
    setPickingUrl(c.url);
    try {
      await onSelect(c);
      onClose();
    } finally {
      setPickingUrl(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t("dl.chooseSourceTitle")}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[84dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[24px] border border-white/[0.12] bg-[#1e1e22] text-white shadow-2xl sm:rounded-[24px]"
        style={{
          animation: "oto-menu-in 240ms cubic-bezier(0.32, 0.72, 0, 1) both",
          paddingBottom: "max(12px, env(safe-area-inset-bottom))",
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] font-bold leading-snug text-white">{t("dl.chooseSourceTitle")}</h3>
            <p className="mt-0.5 truncate text-[12.5px] text-white/60">{title}</p>
            <p className="mt-1 text-[11.5px] text-white/40">{t("dl.chooseSourceHint")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="press grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-xs text-white/80 hover:bg-white/20"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="no-scrollbar flex-1 overflow-y-auto px-3 py-3">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <span className="size-6 animate-spin rounded-full border-2 border-[var(--tint)] border-t-transparent" />
              <p className="text-[13px] text-white/65">{t("dl.loadingSources")}</p>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-6 text-center text-[13px] text-[var(--danger)]">
              {error}
            </div>
          ) : candidates.length === 0 ? (
            <div className="py-12 text-center text-[13px] text-white/55">{t("dl.noSources")}</div>
          ) : (
            <ul className="space-y-1.5" role="list">
              {candidates.map((c) => {
                const isPicking = pickingUrl === c.url;
                const isYt = c.source === "youtube";
                const delta =
                  expectedDuration && expectedDuration > 0 && c.duration > 0
                    ? Math.round(c.duration - expectedDuration)
                    : null;
                return (
                  <li key={c.url} className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(pickingUrl)}
                      onClick={() => void handlePick(c)}
                      className={`press flex min-w-0 flex-1 items-center gap-3 rounded-2xl border p-2.5 text-left transition-colors disabled:opacity-50 ${
                        c.recommended
                          ? "border-[var(--tint)]/45 bg-[var(--tint)]/[0.08] hover:bg-[var(--tint)]/[0.14]"
                          : "border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.08]"
                      }`}
                    >
                      {/* Thumbnail */}
                      <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-[9px] bg-white/10">
                        {c.thumbnail ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.thumbnail}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover"
                          />
                        ) : (
                          <span className="grid size-full place-items-center text-sm text-white/40">♪</span>
                        )}
                        {c.duration > 0 && (
                          <span className="tabular absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[10px] font-semibold leading-none text-white">
                            {fmtTime(c.duration)}
                          </span>
                        )}
                      </div>

                      {/* Info */}
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[13px] font-semibold leading-snug text-white">
                          {c.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-white/55">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                              isYt
                                ? "bg-[#ff2d55]/20 text-[#ff6b81]"
                                : "bg-[#ff7700]/20 text-[#ff9f43]"
                            }`}
                          >
                            {isYt ? "YouTube" : "SoundCloud"}
                          </span>
                          {c.recommended && (
                            <span className="rounded bg-[var(--success)]/20 px-1.5 py-0.5 text-[10px] font-bold leading-none text-[var(--success)]">
                              ★ {t("dl.recommended")}
                            </span>
                          )}
                          {delta !== null && (
                            <span
                              className={`tabular rounded px-1.5 py-0.5 text-[10px] font-medium leading-none ${
                                Math.abs(delta) <= 8
                                  ? "bg-[var(--success)]/15 text-[var(--success)]"
                                  : Math.abs(delta) <= 25
                                    ? "bg-white/10 text-white/70"
                                    : "bg-[var(--warning)]/15 text-[var(--warning)]"
                              }`}
                            >
                              {Math.abs(delta) <= 3 ? "≈" : delta > 0 ? `+${delta}s` : `${delta}s`}
                            </span>
                          )}
                          {c.uploader && <span className="truncate">{c.uploader}</span>}
                        </div>
                      </div>

                      {/* Action indicator */}
                      <div className="shrink-0 pr-0.5">
                        {isPicking ? (
                          <span className="block size-4 animate-spin rounded-full border-2 border-[var(--tint)] border-t-transparent" />
                        ) : (
                          <span className="grid size-8 place-items-center rounded-full bg-[var(--tint)] text-white">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                              <path d="M9 18V5l10-2v7" />
                              <circle cx="6" cy="18" r="3" />
                              <path d="M19 14v6" />
                              <path d="M16 17h6" />
                            </svg>
                          </span>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => togglePreview(c.url)}
                      aria-label={previewUrl === c.url ? t("dl.stopPreviewBtn") : t("dl.previewBtn")}
                      title={previewUrl === c.url ? t("dl.stopPreviewBtn") : t("dl.previewBtn")}
                      className={`press grid size-9 shrink-0 place-items-center rounded-full border text-[11px] transition-colors ${
                        previewUrl === c.url
                          ? "border-[var(--tint)]/50 bg-[var(--tint)]/20 text-[var(--tint-text)]"
                          : "border-white/[0.08] bg-white/[0.04] text-white/75 hover:bg-white/[0.12] hover:text-white"
                      }`}
                    >
                      {previewUrl === c.url && previewLoading ? (
                        <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      ) : previewUrl === c.url ? (
                        <span>❚❚</span>
                      ) : (
                        <span>▶</span>
                      )}
                    </button>

                    <a
                      href={c.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${c.title}`}
                      title="Open original link"
                      className="press grid size-9 shrink-0 place-items-center rounded-full border border-white/[0.08] bg-white/[0.04] text-[12px] text-white/60 hover:bg-white/[0.12] hover:text-white"
                    >
                      ↗
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
