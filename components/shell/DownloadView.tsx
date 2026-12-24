"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, fmtTime, getAccessKey } from "@/lib/client";
import { previewController, type PreviewSnapshot } from "@/lib/preview-player";
import { useLanguage } from "@/lib/i18n";
import { useToast } from "../Toast";
import type { DownloadTask } from "../types";
import type { DownloadCandidate } from "@/src/core/types";
import SourcePickerModal from "./SourcePickerModal";

interface SearchResult {
  id: string;
  title: string;
  artist: string;
  album: string;
  year?: number;
  duration: number;
  coverUrl: string;
  previewUrl: string;
  query: string;
  inLibrary: boolean;
}

interface DuplicateMatch {
  filename: string;
  reason: string;
  song: { title: string; artist: string };
}

interface DownloadViewProps {
  tasks: DownloadTask[];
  onRefreshTasks: () => void;
  onLibraryChanged: () => void;
}

type Mode = "search" | "url" | "status";
type StatusFilter = "all" | "active" | "done" | "failed";

const ACTIVE_STATUSES = new Set<DownloadTask["status"]>([
  "queued",
  "running",
  "downloading",
  "tagging",
  "needs_selection",
]);

const STATUS_META: Record<
  DownloadTask["status"],
  { label: string; badgeCls: string; dotCls: string; active?: boolean }
> = {
  queued: {
    label: "Queued",
    badgeCls: "bg-white/[0.08] text-white/75 border-white/[0.12]",
    dotCls: "bg-white/60",
    active: true,
  },
  running: {
    label: "Preparing",
    badgeCls: "bg-[color-mix(in_srgb,var(--info)_18%,transparent)] text-[var(--info)] border-[color-mix(in_srgb,var(--info)_35%,transparent)]",
    dotCls: "bg-[var(--info)] animate-pulse",
    active: true,
  },
  downloading: {
    label: "Downloading",
    badgeCls: "bg-[color-mix(in_srgb,var(--tint)_20%,transparent)] text-[var(--tint-text)] border-[color-mix(in_srgb,var(--tint)_35%,transparent)]",
    dotCls: "bg-[var(--tint)] animate-pulse",
    active: true,
  },
  tagging: {
    label: "Tagging",
    badgeCls: "bg-[color-mix(in_srgb,var(--info)_18%,transparent)] text-[var(--info)] border-[color-mix(in_srgb,var(--info)_35%,transparent)]",
    dotCls: "bg-[var(--info)] animate-pulse",
    active: true,
  },
  needs_selection: {
    label: "Choose Source",
    badgeCls: "bg-[color-mix(in_srgb,var(--warning)_20%,transparent)] text-[var(--warning)] border-[color-mix(in_srgb,var(--warning)_40%,transparent)]",
    dotCls: "bg-[var(--warning)] animate-pulse",
    active: true,
  },
  done: {
    label: "Done",
    badgeCls: "bg-[color-mix(in_srgb,var(--success)_16%,transparent)] text-[var(--success)] border-[color-mix(in_srgb,var(--success)_32%,transparent)]",
    dotCls: "bg-[var(--success)]",
  },
  error: {
    label: "Failed",
    badgeCls: "bg-[color-mix(in_srgb,var(--danger)_16%,transparent)] text-[var(--danger)] border-[color-mix(in_srgb,var(--danger)_32%,transparent)]",
    dotCls: "bg-[var(--danger)]",
  },
  cancelled: {
    label: "Cancelled",
    badgeCls: "bg-white/[0.06] text-white/45 border-white/[0.10]",
    dotCls: "bg-white/35",
  },
};

function fmtRelative(ts: number): string {
  if (!ts) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export default function DownloadView({ tasks, onRefreshTasks, onLibraryChanged }: DownloadViewProps) {
  const toast = useToast();
  const { t } = useLanguage();
  const [mode, setMode] = useState<Mode>("search");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [queuedIds, setQueuedIds] = useState<Record<string, boolean>>({});
  const [previewSnap, setPreviewSnap] = useState<PreviewSnapshot>(() =>
    previewController.getSnapshot(),
  );
  const [busyTaskIds, setBusyTaskIds] = useState<Record<string, boolean>>({});

  // Batch / URL mode state
  const [rawQuery, setRawQuery] = useState("");
  const [urlBusy, setUrlBusy] = useState(false);
  const [dupes, setDupes] = useState<{ query: string; matches: DuplicateMatch[] } | null>(null);
  const [sourcePicker, setSourcePicker] = useState<{
    kind: "search" | "task";
    title: string;
    query: string;
    expectedDuration?: number;
    searchItem?: SearchResult;
    task?: DownloadTask;
    initialCandidates?: DownloadCandidate[];
  } | null>(null);
  const inFlightDownloadRef = useRef<Set<string>>(new Set());
  const inFlightActionRef = useRef<Set<string>>(new Set());
  const urlTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeQuerySet = useMemo(() => {
    const set = new Set<string>();
    for (const task of tasks) {
      if (ACTIVE_STATUSES.has(task.status)) {
        set.add(task.query.trim().toLowerCase().replace(/\s+/g, " "));
      }
    }
    return set;
  }, [tasks]);

  useEffect(() => {
    return previewController.subscribeState(setPreviewSnap);
  }, []);

  useEffect(() => {
    onRefreshTasks();
    return () => {
      previewController.stop();
    };
  }, [onRefreshTasks]);

  useEffect(() => {
    if (mode === "status") {
      onRefreshTasks();
    }
  }, [mode, onRefreshTasks]);

  const counts = useMemo(() => {
    let active = 0;
    let queued = 0;
    let downloading = 0;
    let done = 0;
    let failed = 0;
    let finished = 0;
    for (const t of tasks) {
      if (t.status === "queued") {
        queued += 1;
        active += 1;
      } else if (t.status === "needs_selection") {
        active += 1;
      } else if (t.status === "downloading" || t.status === "running" || t.status === "tagging") {
        downloading += 1;
        active += 1;
      } else if (t.status === "done") {
        done += 1;
        finished += 1;
      } else if (t.status === "error") {
        failed += 1;
        finished += 1;
      } else if (t.status === "cancelled") {
        finished += 1;
      }
    }
    return { active, queued, downloading, done, failed, finished, total: tasks.length };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const rank = (s: DownloadTask["status"]) => {
      if (s === "downloading" || s === "running" || s === "tagging") return 0;
      if (s === "needs_selection") return 1;
      if (s === "queued") return 2;
      if (s === "error") return 3;
      return 4;
    };
    const ordered = [...tasks].sort((a, b) => {
      const ra = rank(a.status);
      const rb = rank(b.status);
      if (ra !== rb) return ra - rb;
      if (a.status === "queued" && b.status === "queued") {
        return (a.queuePosition ?? 9999) - (b.queuePosition ?? 9999);
      }
      return (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt);
    });
    if (statusFilter === "active") return ordered.filter((t) => ACTIVE_STATUSES.has(t.status));
    if (statusFilter === "done") return ordered.filter((t) => t.status === "done");
    if (statusFilter === "failed") return ordered.filter((t) => t.status === "error" || t.status === "cancelled");
    return ordered;
  }, [tasks, statusFilter]);

  async function runSearch(overrideQuery?: string) {
    const q = (overrideQuery ?? searchTerm).trim();
    if (!q || searching) return;
    setSearching(true);
    setHasSearched(true);
    try {
      const key = getAccessKey();
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
        credentials: "same-origin",
        headers: key ? { "x-oto-key": key } : undefined,
      });
      const data = (await res.json()) as { results?: SearchResult[] };
      setResults(data.results || []);
    } catch {
      toast("Search failed", "error");
    } finally {
      setSearching(false);
    }
  }

  function togglePreview(item: SearchResult) {
    previewController.toggle(item, (reason) => {
      toast(reason === "no_preview" ? t("dl.noPreview") : t("dl.previewFailed"), "warning");
    });
  }

  async function enqueueItem(item: SearchResult, force = false, priority = false, directUrl?: string) {
    const normKey = item.query.trim().toLowerCase().replace(/\s+/g, " ");
    if (
      !directUrl &&
      (inFlightDownloadRef.current.has(normKey) || queuedIds[item.id] || activeQuerySet.has(normKey))
    ) {
      return;
    }
    inFlightDownloadRef.current.add(normKey);
    setQueuedIds((p) => ({ ...p, [item.id]: true }));
    try {
      const result = await api<{
        duplicates: Record<string, DuplicateMatch[]>;
        task: DownloadTask | null;
        alreadyQueued?: boolean;
        instant?: boolean;
      }>("/api/download", {
        method: "POST",
        body: JSON.stringify({
          query: item.query,
          duration: item.duration || undefined,
          force,
          priority,
          directUrl,
        }),
      });
      if (Object.keys(result.duplicates || {}).length > 0 && !force) {
        toast(`Already in library: ${item.title}`, "warning");
        return;
      }
      if (result.instant) {
        toast(t("search.instantAddedToast", { title: item.title }), "success");
      } else if (result.alreadyQueued) {
        toast(t("dl.alreadyQueued", { title: item.title }), "info");
      } else if (directUrl) {
        toast(t("dl.sourceSelectedToast"), "success");
      } else {
        toast(t("search.addedToast", { title: item.title }), "success");
      }
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Download failed", "error");
      setQueuedIds((p) => ({ ...p, [item.id]: false }));
    } finally {
      inFlightDownloadRef.current.delete(normKey);
    }
  }

  async function selectSourceForTask(task: DownloadTask, candidate: DownloadCandidate) {
    const lockKey = `select:${task.id}`;
    if (inFlightActionRef.current.has(lockKey)) return;
    inFlightActionRef.current.add(lockKey);
    setBusyTaskIds((p) => ({ ...p, [task.id]: true }));
    try {
      await api(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "select", url: candidate.url, priority: true }),
      });
      toast(t("dl.sourceSelectedToast"), "success");
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed to select source", "error");
    } finally {
      inFlightActionRef.current.delete(lockKey);
      setBusyTaskIds((p) => {
        const next = { ...p };
        delete next[task.id];
        return next;
      });
    }
  }

  async function submitRaw(force = false, priority = false) {
    const lines = Array.from(
      new Set(
        rawQuery
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean),
      ),
    );
    if (lines.length === 0 || urlBusy) return;
    setUrlBusy(true);
    try {
      // Single-line submission keeps duplicate confirmation flow intact
      if (lines.length === 1) {
        const value = lines[0];
        const result = await api<{
          duplicates: Record<string, DuplicateMatch[]>;
          task: DownloadTask | null;
          alreadyQueued?: boolean;
          batchCount?: number;
          skippedCount?: number;
        }>("/api/download", {
          method: "POST",
          body: JSON.stringify({ query: value, force, priority }),
        });
        const keys = Object.keys(result.duplicates || {});
        if (keys.length > 0 && !force) {
          setDupes({ query: value, matches: result.duplicates[keys[0]] });
          return;
        }
        setDupes(null);
        setRawQuery("");
        if (typeof result.batchCount === "number" && result.batchCount > 0) {
          toast(t("dl.batchQueued", { count: result.batchCount }), "success");
        } else {
          toast(
            result.alreadyQueued
              ? t("dl.alreadyQueued", { title: value })
              : priority
                ? t("dl.prioritizedToast")
                : "Download queued",
            result.alreadyQueued ? "info" : "success",
          );
        }
        onRefreshTasks();
        setMode("status");
        return;
      }

      // Multi-line batch submission: queue each line independently so one bad line never blocks the rest
      let added = 0;
      let skipped = 0;
      const orderedLines = priority ? [...lines].reverse() : lines;
      for (const line of orderedLines) {
        try {
          const result = await api<{
            duplicates: Record<string, DuplicateMatch[]>;
            task: DownloadTask | null;
            alreadyQueued?: boolean;
            batchCount?: number;
            skippedCount?: number;
          }>("/api/download", {
            method: "POST",
            body: JSON.stringify({ query: line, force, priority }),
          });
          if (typeof result.batchCount === "number") {
            added += result.batchCount;
            skipped += result.skippedCount ?? 0;
          } else if (Object.keys(result.duplicates || {}).length > 0 || result.alreadyQueued) {
            skipped += 1;
          } else {
            added += 1;
          }
        } catch {
          skipped += 1;
        }
      }
      setDupes(null);
      setRawQuery("");
      if (added > 0) {
        toast(t("dl.batchQueued", { count: added }), "success");
      } else if (skipped > 0) {
        toast(t("dl.alreadyQueued", { title: `${skipped}` }), "info");
      }
      onRefreshTasks();
      setMode("status");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Download failed", "error");
    } finally {
      setUrlBusy(false);
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setRawQuery((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
        setDupes(null);
        urlTextareaRef.current?.focus();
      }
    } catch {
      urlTextareaRef.current?.focus();
    }
  }

  async function prioritizeTask(task: DownloadTask) {
    const lockKey = `prio:${task.id}`;
    if (inFlightActionRef.current.has(lockKey)) return;
    inFlightActionRef.current.add(lockKey);
    setBusyTaskIds((p) => ({ ...p, [task.id]: true }));
    try {
      await api(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "prioritize" }),
      });
      toast(t("dl.prioritizedToast"), "success");
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not prioritize task", "error");
    } finally {
      inFlightActionRef.current.delete(lockKey);
      setBusyTaskIds((p) => {
        const next = { ...p };
        delete next[task.id];
        return next;
      });
    }
  }

  async function cancelTask(taskId: string) {
    const lockKey = `cancel:${taskId}`;
    if (inFlightActionRef.current.has(lockKey)) return;
    inFlightActionRef.current.add(lockKey);
    setBusyTaskIds((p) => ({ ...p, [taskId]: true }));
    try {
      await api(`/api/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" });
      toast("Download cancelled", "info");
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not cancel task", "error");
    } finally {
      inFlightActionRef.current.delete(lockKey);
      setBusyTaskIds((p) => {
        const next = { ...p };
        delete next[taskId];
        return next;
      });
    }
  }

  async function retryTask(task: DownloadTask) {
    const lockKey = `retry:${task.id}`;
    if (inFlightActionRef.current.has(lockKey)) return;
    inFlightActionRef.current.add(lockKey);
    setBusyTaskIds((p) => ({ ...p, [task.id]: true }));
    try {
      const res = await api<{ task: DownloadTask; alreadyQueued?: boolean }>(
        `/api/tasks/${encodeURIComponent(task.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ action: "retry" }),
        },
      );
      toast(
        res.alreadyQueued ? t("dl.alreadyQueued", { title: task.query }) : `Re-queued: ${task.query}`,
        res.alreadyQueued ? "info" : "success",
      );
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Retry failed", "error");
    } finally {
      inFlightActionRef.current.delete(lockKey);
      setBusyTaskIds((p) => {
        const next = { ...p };
        delete next[task.id];
        return next;
      });
    }
  }

  async function clearDone() {
    try {
      await api("/api/tasks", { method: "DELETE" });
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Failed to clear", "error");
    }
  }

  return (
    <section className="view-enter flex min-w-0 flex-1 flex-col overflow-hidden bg-base" aria-label="Add Music">
      <div
        className="no-scrollbar md:scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden px-4 pb-36 md:px-9 md:pb-28"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + var(--space-5))" }}
      >
        <div className="mx-auto w-full max-w-[920px]">
          {/* Header + 3-Tab Switcher (Search · URL · Status) */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="t-title-large font-bold tracking-tight text-label">{t("dl.title")}</h1>
              <p className="t-footnote mt-1 max-w-md text-label-3">
                {t("dl.subtitle")}
              </p>
            </div>

            <div
              className="grid w-full grid-cols-3 gap-1 rounded-full border border-[var(--sep-glass)] bg-surface p-1 md:inline-flex md:w-auto"
              role="tablist"
            >
              {(
                [
                  ["search", t("dl.tabSearch"), t("dl.tabSearch")],
                  ["url", t("dl.tabUrl"), t("dl.tabUrl")],
                  ["status", t("dl.tabStatus"), t("dl.tabStatus")],
                ] as const
              ).map(([id, short, full]) => {
                const isStatus = id === "status";
                const showBadge = isStatus && (counts.active > 0 || counts.failed > 0 || counts.total > 0);
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={mode === id}
                    onClick={() => setMode(id)}
                    className={`press inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-semibold transition-colors md:px-3.5 md:text-xs ${
                      mode === id ? "bg-[var(--tint)] text-white" : "text-label-2 hover:text-label"
                    }`}
                  >
                    <span className="md:hidden">{short}</span>
                    <span className="hidden md:inline">{full}</span>
                    {showBadge && (
                      <span
                        className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular ${
                          mode === id
                            ? "bg-white/25 text-white"
                            : counts.active > 0
                              ? "bg-[var(--tint)] text-white"
                              : counts.failed > 0
                                ? "bg-[var(--danger)] text-white"
                                : "bg-white/15 text-white/80"
                        }`}
                      >
                        {counts.active > 0 ? counts.active : counts.total}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mode 1: Visual Search & 1-Click Download */}
          {mode === "search" && (
            <div className="mt-6 space-y-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runSearch();
                }}
                className="flex items-center gap-2.5"
              >
                <div className="relative flex-1">
                  <svg
                    className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-label-3"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={t("dl.searchPlaceholder")}
                    className="h-11 w-full rounded-full border border-[var(--sep-glass)] bg-surface pl-11 pr-4 text-[16px] text-label outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching || !searchTerm.trim()}
                  className="press h-11 shrink-0 rounded-full bg-[var(--tint)] px-6 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
                >
                  {searching ? t("dl.searching") : t("dl.searchBtn")}
                </button>
              </form>

              {counts.active > 0 && (
                <button
                  type="button"
                  onClick={() => setMode("status")}
                  className="press flex w-full items-center justify-between rounded-2xl border border-white/[0.12] bg-surface px-4 py-3 text-left transition-colors hover:bg-surface-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="size-2 shrink-0 animate-pulse rounded-full bg-[var(--tint)]" />
                    <span className="truncate text-[13.5px] font-medium text-white">
                      {counts.active === 1 ? t("dl.inProgressSingle") : t("dl.inProgress", { count: counts.active })}
                    </span>
                  </div>
                  <span className="shrink-0 text-[13px] font-semibold text-[var(--tint-text)]">
                    {t("dl.viewStatus")}
                  </span>
                </button>
              )}

              {results.length > 0 && (
                <ul className="divide-y divide-[var(--sep)] overflow-hidden rounded-2xl border border-[var(--sep)] bg-surface" role="list">
                  {results.map((item) => {
                    const isPreviewing = previewSnap.id === item.id;
                    const isLoadingPreview = isPreviewing && previewSnap.status === "loading";
                    const normQuery = item.query.trim().toLowerCase().replace(/\s+/g, " ");
                    const queued = Boolean(queuedIds[item.id]) || activeQuerySet.has(normQuery);
                    const hasPreview = Boolean(item.previewUrl);
                    return (
                      <li
                        key={item.id}
                        className={`relative flex items-center gap-3 px-3.5 py-3 transition-colors sm:gap-3.5 sm:px-4 ${
                          isPreviewing ? "bg-white/[0.06]" : "hover:bg-white/[0.03]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => togglePreview(item)}
                          disabled={!hasPreview}
                          aria-label={isPreviewing ? `Stop preview ${item.title}` : `Preview ${item.title}`}
                          className="group flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default sm:gap-3.5"
                        >
                          <div className="relative size-[52px] shrink-0 overflow-hidden rounded-[10px] border border-white/[0.08] bg-surface-2">
                            {item.coverUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={item.coverUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                            ) : (
                              <span className="grid h-full w-full place-items-center text-label-3">♪</span>
                            )}
                            {hasPreview && (
                              isPreviewing ? (
                                <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white">
                                  {isLoadingPreview ? (
                                    <span className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                                  ) : (
                                    <span className="flex h-3.5 items-end gap-[2.5px]">
                                      <span className="h-2.5 w-[2.5px] animate-pulse rounded-full bg-white" />
                                      <span className="h-3.5 w-[2.5px] animate-pulse rounded-full bg-white [animation-delay:140ms]" />
                                      <span className="h-2 w-[2.5px] animate-pulse rounded-full bg-white [animation-delay:280ms]" />
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="absolute bottom-1 right-1 grid size-5 place-items-center rounded-full bg-black/65 text-[9px] text-white backdrop-blur-sm transition-transform group-hover:scale-110 group-hover:bg-[var(--tint)]">
                                  ▶
                                </span>
                              )
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`t-subheadline truncate font-semibold ${
                                isPreviewing ? "text-[var(--tint-text)]" : "text-label"
                              }`}
                            >
                              {item.title}
                            </p>
                            <p className="t-caption truncate text-label-2">
                              {isPreviewing
                                ? `${isLoadingPreview ? t("dl.previewLoading") : t("search.previewing")} · `
                                : ""}
                              {item.artist}
                              {item.album ? ` · ${item.album}` : ""}
                              {item.year ? ` (${item.year})` : ""}
                            </p>
                            {item.duration > 0 && (
                              <p className="t-caption-2 tabular mt-0.5 text-label-3">{fmtTime(item.duration)}</p>
                            )}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-2">
                          {hasPreview && (
                            <button
                              type="button"
                              onClick={() => togglePreview(item)}
                              aria-label={isPreviewing ? `Stop preview ${item.title}` : `Preview ${item.title}`}
                              className={`press inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                isPreviewing
                                  ? "border-[var(--tint)]/50 bg-[var(--tint)]/20 text-[var(--tint-text)]"
                                  : "border-white/15 bg-white/[0.07] text-white/90 hover:bg-white/[0.14]"
                              }`}
                            >
                              {isLoadingPreview ? (
                                <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                              ) : (
                                <span className="text-[10px] leading-none">{isPreviewing ? "❚❚" : "▶"}</span>
                              )}
                              <span>{isPreviewing ? t("dl.stopPreviewBtn") : t("dl.previewBtn")}</span>
                            </button>
                          )}

                          {item.inLibrary ? (
                            <span className="t-caption shrink-0 rounded-full bg-[color-mix(in_srgb,var(--success)_18%,transparent)] px-3 py-1.5 font-medium text-[var(--success)]">
                              ✓ {t("search.inLibrary")}
                            </span>
                          ) : queued ? (
                            <button
                              type="button"
                              onClick={() => setMode("status")}
                              className="press t-caption shrink-0 rounded-full bg-white/10 px-3 py-1.5 font-medium text-label-2 hover:bg-white/15"
                            >
                              {t("dl.statusQueued")} →
                            </button>
                          ) : (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setSourcePicker({
                                    kind: "search",
                                    title: `${item.artist} — ${item.title}`,
                                    query: item.query,
                                    expectedDuration: item.duration || undefined,
                                    searchItem: item,
                                  })
                                }
                                title={t("dl.chooseSourceTitle")}
                                className="press rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-white/80 hover:bg-white/[0.14] hover:text-white"
                              >
                                {t("dl.chooseSource")}
                              </button>
                              <button
                                type="button"
                                onClick={() => void enqueueItem(item)}
                                className="press inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--tint)] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 sm:px-4"
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                                  <path d="M9 18V5l10-2v7" />
                                  <circle cx="6" cy="18" r="3" />
                                  <path d="M19 14v6" />
                                  <path d="M16 17h6" />
                                </svg>
                                <span>{t("dl.downloadBtn")}</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {isPreviewing && (
                          <div
                            aria-hidden
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/[0.08]"
                          >
                            <div
                              className="h-full w-full origin-left bg-[var(--tint)] transition-transform duration-200 ease-linear"
                              style={{ transform: `scaleX(${Math.max(0.03, previewSnap.progress)})` }}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              {hasSearched && !searching && results.length === 0 && (
                <div className="rounded-2xl border border-[var(--sep)] bg-surface px-6 py-10 text-center">
                  <p className="t-subheadline text-label-2">{t("dl.noMatches", { query: searchTerm })}</p>
                  <p className="t-caption mt-1 text-label-3">
                    {t("dl.noMatchesHint")}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Mode 2: URL / Batch Download */}
          {mode === "url" && (
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl border border-[var(--sep)] bg-surface p-5">
                <div className="flex items-center justify-between gap-2">
                  <label className="t-caption block font-medium text-label-2" htmlFor="oto-url-input">
                    {t("dl.urlLabel")}
                  </label>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void pasteFromClipboard()}
                      className="press rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-white/80 hover:bg-white/[0.12]"
                    >
                      {t("dl.pasteBtn")}
                    </button>
                    {rawQuery.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setRawQuery("");
                          setDupes(null);
                          urlTextareaRef.current?.focus();
                        }}
                        className="press rounded-full border border-white/[0.12] bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-white/65 hover:bg-white/[0.12] hover:text-white"
                      >
                        {t("dl.clearBtn")}
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  ref={urlTextareaRef}
                  id="oto-url-input"
                  rows={4}
                  value={rawQuery}
                  onChange={(e) => {
                    setRawQuery(e.target.value);
                    setDupes(null);
                  }}
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={"https://www.youtube.com/watch?v=...\nJay Chou - 晴天"}
                  className="select-text mt-2.5 w-full resize-none rounded-xl border border-[var(--sep)] bg-base p-3.5 text-[16px] leading-relaxed text-label outline-none placeholder:text-label-3 focus:border-[var(--tint)] md:resize-y"
                />
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void submitRaw(false, true)}
                    disabled={urlBusy || !rawQuery.trim()}
                    className="press rounded-full border border-[var(--tint)]/50 bg-[var(--tint)]/15 px-4 py-2 text-xs font-semibold text-[var(--tint-text)] hover:bg-[var(--tint)]/25 disabled:opacity-40"
                  >
                    ↑ {t("dl.priorityDownload")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submitRaw(false, false)}
                    disabled={urlBusy || !rawQuery.trim()}
                    className="press rounded-full bg-[var(--tint)] px-5 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-40"
                  >
                    {urlBusy ? t("dl.queuing") : t("dl.addToQueue")}
                  </button>
                </div>
              </div>

              {dupes && (
                <div className="rounded-2xl border border-[color-mix(in_srgb,var(--warning)_40%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] p-4">
                  <p className="t-subheadline font-semibold text-[var(--warning)]">{t("dl.dupeDetected")}</p>
                  <ul className="t-caption mt-1.5 space-y-1 text-label-2">
                    {dupes.matches.map((m) => (
                      <li key={m.filename}>
                        {m.song.artist} — {m.song.title} <span className="text-label-3">({m.reason})</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void submitRaw(true)}
                      className="press rounded-full bg-[color-mix(in_srgb,var(--warning)_22%,transparent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--warning)]"
                    >
                      {t("dl.downloadAnyway")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDupes(null)}
                      className="press px-3 py-1.5 text-xs text-label-3"
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Mode 3: Dedicated Download Status View (replaces Upload) */}
          {mode === "status" && (
            <div className="mt-6 space-y-5">
              {/* Summary KPI cards */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <StatCard
                  label={t("dl.statusDownloading")}
                  value={counts.downloading}
                  accent={counts.downloading > 0 ? "text-[var(--tint-text)]" : "text-white"}
                  pulse={counts.downloading > 0}
                />
                <StatCard
                  label={t("dl.statusQueued")}
                  value={counts.queued}
                  accent={counts.queued > 0 ? "text-[var(--info)]" : "text-white"}
                />
                <StatCard
                  label={t("dl.kpiCompleted")}
                  value={counts.done}
                  accent={counts.done > 0 ? "text-[var(--success)]" : "text-white"}
                />
                <StatCard
                  label={t("dl.statusFailed")}
                  value={counts.failed}
                  accent={counts.failed > 0 ? "text-[var(--danger)]" : "text-white"}
                />
              </div>

              {/* Filter chips + Refresh / Clear actions */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["all", `${t("dl.statusAll")} (${counts.total})`],
                      ["active", `${t("dl.statusActive")} (${counts.active})`],
                      ["done", `${t("dl.statusDone")} (${counts.done})`],
                      ["failed", `${t("dl.statusFailed")} (${counts.failed})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setStatusFilter(id)}
                      className={`press rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                        statusFilter === id
                          ? "bg-white text-black font-semibold"
                          : "border border-white/[0.12] bg-white/[0.06] text-white/75 hover:bg-white/[0.12]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onRefreshTasks();
                      onLibraryChanged();
                    }}
                    className="press rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 text-[12.5px] font-medium text-white/80 hover:bg-white/[0.12]"
                  >
                    Refresh
                  </button>
                  {counts.finished > 0 && (
                    <button
                      type="button"
                      onClick={() => void clearDone()}
                      className="press rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1.5 text-[12.5px] font-medium text-white/75 hover:bg-white/[0.12] hover:text-white"
                    >
                      {t("dl.clearFinished")}
                    </button>
                  )}
                </div>
              </div>

              {/* Task list */}
              {filteredTasks.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.10] bg-surface px-6 py-14 text-center">
                  <p className="text-[16px] font-semibold text-white/80">
                    {counts.total === 0 ? "No Downloads Yet" : "No Matching Tasks"}
                  </p>
                  <p className="mt-1.5 text-[13.5px] text-white/45">
                    {counts.total === 0
                      ? "Songs you add from Search or URL will show live download progress here."
                      : "Switch filter above to see other download tasks."}
                  </p>
                  {counts.total === 0 && (
                    <div className="mt-5 flex items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setMode("search")}
                        className="press rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-black"
                      >
                        Search Songs
                      </button>
                      <button
                        type="button"
                        onClick={() => setMode("url")}
                        className="press rounded-full border border-white/15 bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-white"
                      >
                        Paste URL
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <ul className="space-y-2.5" role="list">
                  {filteredTasks.map((task) => {
                    const meta = STATUS_META[task.status] ?? STATUS_META.queued;
                    const isActive = ACTIVE_STATUSES.has(task.status);
                    const isBusy = Boolean(busyTaskIds[task.id]);
                    const pct = Math.min(100, Math.max(0, Math.round(task.progress || 0)));

                    return (
                      <li
                        key={task.id}
                        className="rounded-2xl border border-white/[0.10] bg-surface px-4 py-3.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[15px] font-semibold text-white">
                              {task.filename ? task.filename.replace(/\.[^.]+$/, "") : task.query}
                            </p>
                            {task.filename && task.filename.replace(/\.[^.]+$/, "") !== task.query && (
                              <p className="mt-0.5 truncate text-[12px] text-white/40">{task.query}</p>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {task.priority && task.status === "queued" && (
                              <span className="inline-flex shrink-0 items-center rounded-full border border-[var(--tint)]/40 bg-[var(--tint)]/15 px-2 py-0.5 text-[10.5px] font-semibold text-[var(--tint-text)]">
                                ↑ {t("dl.prioritized")}
                              </span>
                            )}
                            <span
                              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${meta.badgeCls}`}
                            >
                              <span className={`size-1.5 rounded-full ${meta.dotCls}`} />
                              {meta.label}
                              {task.status === "queued" && task.queuePosition ? ` #${task.queuePosition}` : ""}
                            </span>
                          </div>
                        </div>

                        {/* Progress bar for active tasks */}
                        {isActive && (
                          <div className="mt-3">
                            <div className="h-[6px] w-full overflow-hidden rounded-full bg-white/[0.10]">
                              {task.status === "downloading" ? (
                                <div
                                  className="h-full rounded-full bg-[var(--tint)] transition-[width] duration-300 ease-out"
                                  style={{ width: `${Math.max(4, pct)}%` }}
                                />
                              ) : (
                                <div
                                  className={`h-full rounded-full ${
                                    task.status === "tagging"
                                      ? "w-full animate-pulse bg-[var(--info)]"
                                      : "w-1/3 animate-pulse bg-white/35"
                                  }`}
                                />
                              )}
                            </div>
                          </div>
                        )}

                        {/* Status details & actions row */}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <p className="tabular min-w-0 flex-1 truncate text-[12.5px] text-white/55">
                            {task.message || meta.label}
                            {task.status === "downloading" && pct > 0 ? ` · ${pct}%` : ""}
                            {task.speed ? ` · ${task.speed}` : ""}
                            {task.eta ? ` · ETA ${task.eta}` : ""}
                            {task.updatedAt ? ` · ${fmtRelative(task.updatedAt)}` : ""}
                          </p>

                          <div className="flex shrink-0 items-center gap-2">
                            {(task.status === "needs_selection" || task.status === "error") && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setSourcePicker({
                                    kind: "task",
                                    title: task.query,
                                    query: task.query,
                                    task,
                                    initialCandidates: task.candidates,
                                  })
                                }
                                className={`press rounded-full px-3 py-1 text-[12px] font-semibold disabled:opacity-40 ${
                                  task.status === "needs_selection"
                                    ? "bg-[var(--warning)] text-black hover:brightness-110"
                                    : "border border-[var(--warning)]/45 bg-[var(--warning)]/15 text-[var(--warning)] hover:bg-[var(--warning)]/25"
                                }`}
                              >
                                {t("dl.selectSourceBtn")}
                              </button>
                            )}
                            {task.status === "queued" && (task.queuePosition ?? 99) > 1 && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void prioritizeTask(task)}
                                className="press rounded-full border border-[var(--tint)]/45 bg-[var(--tint)]/15 px-3 py-1 text-[12px] font-semibold text-[var(--tint-text)] hover:bg-[var(--tint)]/25 disabled:opacity-40"
                              >
                                ↑ {t("dl.prioritize")}
                              </button>
                            )}
                            {isActive && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void cancelTask(task.id)}
                                className="press rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1 text-[12px] font-medium text-white/75 hover:bg-white/[0.14] hover:text-white disabled:opacity-40"
                              >
                                {t("dl.cancel")}
                              </button>
                            )}
                            {(task.status === "error" || task.status === "cancelled") && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void retryTask(task)}
                                className="press rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-black hover:bg-white/90 disabled:opacity-40"
                              >
                                {t("dl.retry")}
                              </button>
                            )}
                          </div>
                        </div>

                        {task.error && (
                          <p className="mt-2 rounded-xl border border-[color-mix(in_srgb,var(--danger)_30%,transparent)] bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-3 py-2 text-[12.5px] text-[var(--danger)]">
                            {task.error}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {sourcePicker && (
        <SourcePickerModal
          title={sourcePicker.title}
          query={sourcePicker.query}
          expectedDuration={sourcePicker.expectedDuration}
          initialCandidates={sourcePicker.initialCandidates}
          onClose={() => setSourcePicker(null)}
          onSelect={async (candidate) => {
            if (sourcePicker.kind === "task" && sourcePicker.task) {
              await selectSourceForTask(sourcePicker.task, candidate);
            } else if (sourcePicker.kind === "search" && sourcePicker.searchItem) {
              await enqueueItem(sourcePicker.searchItem, false, true, candidate.url);
            }
          }}
        />
      )}
    </section>
  );
}

function StatCard({
  label,
  value,
  accent,
  pulse = false,
}: {
  label: string;
  value: number;
  accent: string;
  pulse?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-white/[0.10] bg-surface px-4 py-3">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-white/45">{label}</span>
        {pulse && <span className="size-2 animate-pulse rounded-full bg-[var(--tint)]" />}
      </div>
      <p className={`tabular mt-1 text-[22px] font-bold leading-tight ${accent}`}>{value}</p>
    </div>
  );
}
