"use client";

import { useEffect, useRef, useState } from "react";
import { api, fmtTime } from "@/lib/client";
import { useToast } from "../Toast";
import UploadPanel from "../UploadPanel";
import type { DownloadTask } from "../types";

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

const STATUS_STYLE: Record<string, { glyph: string; cls: string }> = {
  done: { glyph: "✓", cls: "text-[var(--success)]" },
  error: { glyph: "✕", cls: "text-[var(--danger)]" },
  cancelled: { glyph: "—", cls: "text-label-3" },
  queued: { glyph: "…", cls: "text-[var(--info)]" },
  downloading: { glyph: "↓", cls: "text-[var(--tint-text)]" },
  tagging: { glyph: "⟳", cls: "text-[var(--info)]" },
  running: { glyph: "↓", cls: "text-[var(--tint-text)]" },
};

export default function DownloadView({ tasks, onRefreshTasks, onLibraryChanged }: DownloadViewProps) {
  const toast = useToast();
  const [mode, setMode] = useState<"search" | "url" | "upload">("search");
  const [searchTerm, setSearchTerm] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [queuedIds, setQueuedIds] = useState<Record<string, boolean>>({});
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Batch / URL mode state
  const [rawQuery, setRawQuery] = useState("");
  const [urlBusy, setUrlBusy] = useState(false);
  const [dupes, setDupes] = useState<{ query: string; matches: DuplicateMatch[] } | null>(null);

  useEffect(() => {
    return () => {
      previewAudioRef.current?.pause();
    };
  }, []);

  async function runSearch(overrideQuery?: string) {
    const q = (overrideQuery ?? searchTerm).trim();
    if (!q || searching) return;
    setSearching(true);
    setHasSearched(true);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      const data = (await res.json()) as { results?: SearchResult[] };
      setResults(data.results || []);
    } catch {
      toast("Search failed", "error");
    } finally {
      setSearching(false);
    }
  }

  function togglePreview(item: SearchResult) {
    if (!item.previewUrl) return;
    if (previewId === item.id) {
      previewAudioRef.current?.pause();
      setPreviewId(null);
      return;
    }
    if (!previewAudioRef.current) {
      previewAudioRef.current = new Audio();
      previewAudioRef.current.onended = () => setPreviewId(null);
    }
    previewAudioRef.current.src = item.previewUrl;
    void previewAudioRef.current
      .play()
      .then(() => setPreviewId(item.id))
      .catch(() => setPreviewId(null));
  }

  async function enqueueItem(item: SearchResult, force = false) {
    setQueuedIds((p) => ({ ...p, [item.id]: true }));
    try {
      const result = await api<{ duplicates: Record<string, DuplicateMatch[]>; task: DownloadTask | null }>(
        "/api/download",
        { method: "POST", body: JSON.stringify({ query: item.query, force }) },
      );
      if (Object.keys(result.duplicates || {}).length > 0 && !force) {
        toast(`Already in library: ${item.title}`, "warning");
        return;
      }
      toast(`Queued: ${item.title}`, "success");
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Download failed", "error");
      setQueuedIds((p) => ({ ...p, [item.id]: false }));
    }
  }

  async function submitRaw(force = false) {
    const value = rawQuery.trim();
    if (!value || urlBusy) return;
    setUrlBusy(true);
    try {
      const result = await api<{ duplicates: Record<string, DuplicateMatch[]>; task: DownloadTask | null }>(
        "/api/download",
        { method: "POST", body: JSON.stringify({ query: value, force }) },
      );
      const keys = Object.keys(result.duplicates || {});
      if (keys.length > 0 && !force) {
        setDupes({ query: value, matches: result.duplicates[keys[0]] });
        return;
      }
      setDupes(null);
      setRawQuery("");
      toast("Download queued", "success");
      onRefreshTasks();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Download failed", "error");
    } finally {
      setUrlBusy(false);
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
    <section className="view-enter flex min-w-0 flex-1 flex-col overflow-hidden" aria-label="Add Music">
      <div
        className="no-scrollbar md:scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden px-4 pb-36 md:px-9 md:pb-28"
        style={{ paddingTop: "max(var(--space-6), env(safe-area-inset-top))" }}
      >
        {/* Header + Segmented Switcher */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="t-title-large font-bold tracking-tight text-label">Add Music</h1>
            <p className="t-footnote mt-1 max-w-md text-label-3">
              Search with 30s preview, paste a URL, or upload.
            </p>
          </div>

          {/*
            Three labels of very different length in a fixed 3-column grid made
            "Search & Download" wrap and squeeze the others. The short label is
            shown on phones, the full one from md up.
          */}
          <div
            className="grid w-full grid-cols-3 gap-1 rounded-full border border-[var(--sep-glass)] bg-surface p-1 md:inline-flex md:w-auto"
            role="tablist"
          >
            {(
              [
                ["search", "Search", "Search & Download"],
                ["url", "URL", "URL / Batch"],
                ["upload", "Upload", "Upload"],
              ] as const
            ).map(([id, short, full]) => (
              <button
                key={id}
                role="tab"
                aria-selected={mode === id}
                onClick={() => setMode(id)}
                className={`press whitespace-nowrap rounded-full px-2 py-1.5 text-[13px] font-semibold transition-colors md:px-3.5 md:text-xs ${
                  mode === id ? "bg-[var(--tint)] text-white" : "text-label-2 hover:text-label"
                }`}
              >
                <span className="md:hidden">{short}</span>
                <span className="hidden md:inline">{full}</span>
              </button>
            ))}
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
                  placeholder="Song, artist, or album…"
                  className="t-subheadline h-11 w-full rounded-full border border-[var(--sep-glass)] bg-surface pl-11 pr-4 text-label outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !searchTerm.trim()}
                className="press h-11 shrink-0 rounded-full bg-[var(--tint)] px-6 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
              >
                {searching ? "Searching…" : "Search"}
              </button>
            </form>

            {searching && (
              <div className="space-y-2.5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-[68px] animate-pulse rounded-2xl bg-surface" />
                ))}
              </div>
            )}

            {!searching && results.length > 0 && (
              <ul className="cascade space-y-2" role="list">
                {results.map((item, idx) => {
                  const isPreviewing = previewId === item.id;
                  const isQueued = Boolean(queuedIds[item.id]);
                  return (
                    <li
                      key={item.id}
                      style={{ ["--i" as string]: Math.min(idx, 12) }}
                      className="flex items-center gap-3.5 rounded-2xl border border-[var(--sep)] bg-surface/80 p-2.5 transition-colors hover:bg-surface"
                    >
                      <button
                        type="button"
                        onClick={() => togglePreview(item)}
                        disabled={!item.previewUrl}
                        aria-label={isPreviewing ? `Stop preview ${item.title}` : `Preview ${item.title}`}
                        className="press group relative size-13 shrink-0 overflow-hidden rounded-[10px] bg-surface-2"
                      >
                        {item.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={item.coverUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <span className="grid h-full w-full place-items-center text-label-3">♪</span>
                        )}
                        {item.previewUrl && (
                          <span
                            className={`absolute inset-0 grid place-items-center bg-black/50 text-xs text-white transition-opacity ${
                              isPreviewing ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                            }`}
                          >
                            {isPreviewing ? "❚❚" : "▶"}
                          </span>
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p className="t-subheadline truncate font-semibold text-label">{item.title}</p>
                        <p className="t-caption truncate text-label-2">
                          {item.artist}
                          {item.album ? ` · ${item.album}` : ""}
                          {item.year ? ` (${item.year})` : ""}
                        </p>
                      </div>

                      <span className="t-caption tabular hidden shrink-0 text-label-3 sm:inline">
                        {item.duration ? fmtTime(item.duration) : ""}
                      </span>

                      {item.inLibrary ? (
                        <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--success)_18%,transparent)] px-3 py-1.5 text-xs font-semibold text-[var(--success)]">
                          In Library ✓
                        </span>
                      ) : isQueued ? (
                        <span className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-label-2">
                          Queued…
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void enqueueItem(item)}
                          className="press shrink-0 rounded-full bg-[var(--tint)] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110"
                        >
                          + Download
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {!searching && !hasSearched && results.length === 0 && (
              <div className="pt-2">
                <p className="t-caption mb-3 font-semibold uppercase tracking-wider text-label-3">
                  Quick Discover
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {[
                    { title: "Mandopop Classics", sub: "Penny Tai · Cheer Chen", q: "Cheer Chen", grad: "from-[#4A1942] to-[#1A1423]" },
                    { title: "City Pop & Retro", sub: "Tatsuro · Miki Matsubara", q: "City Pop", grad: "from-[#1E3A5F] to-[#0F172A]" },
                    { title: "Indie & Dream", sub: "Sunset Rollercoaster · deca joins", q: "Sunset Rollercoaster", grad: "from-[#064E3B] to-[#0D1B1E]" },
                    { title: "J-Pop & Anime", sub: "Fujii Kaze · Kenshi Yonezu", q: "Fujii Kaze", grad: "from-[#7C2D12] to-[#1C1210]" },
                    { title: "Cantopop", sub: "Beyond · Eason Chan", q: "Eason Chan", grad: "from-[#3B0764] to-[#140C1C]" },
                    { title: "R&B / Neo-Soul", sub: "LINION · Moon Tang", q: "Moon Tang", grad: "from-[#374151] to-[#111827]" },
                  ].map((card) => (
                    <button
                      key={card.title}
                      type="button"
                      onClick={() => {
                        setSearchTerm(card.q);
                        void runSearch(card.q);
                      }}
                      className={`press group relative flex min-h-[92px] flex-col justify-between overflow-hidden rounded-[var(--r-lg)] border border-white/12 bg-gradient-to-br ${card.grad} p-3 text-left transition-transform active:scale-[0.98] sm:min-h-[104px] sm:p-4`}
                    >
                      <p className="text-[14px] font-bold text-white">{card.title}</p>
                      <p className="mt-1 truncate text-[11px] text-white/65">{card.sub}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!searching && hasSearched && results.length === 0 && (
              <p className="t-footnote py-8 text-center text-label-3">
                No catalog matches found. Try switching to “URL / Batch” to download directly by link or query.
              </p>
            )}
          </div>
        )}

        {/* Mode 2: Paste URL / Batch */}
        {mode === "url" && (
          <div className="mt-6 space-y-4">
            <div className="rounded-2xl border border-[var(--sep)] bg-surface p-4">
              <label htmlFor="oto-url-input" className="t-caption block font-semibold text-label-2">
                Paste YouTube / Spotify / SoundCloud link or “Artist - Song”
              </label>
              <textarea
                id="oto-url-input"
                value={rawQuery}
                onChange={(e) => {
                  setRawQuery(e.target.value);
                  if (dupes) setDupes(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void submitRaw();
                  }
                }}
                rows={3}
                placeholder="https://www.youtube.com/watch?v=... or Penny Tai - 你要的愛"
                className="t-subheadline mt-2 w-full resize-none rounded-xl border border-[var(--sep-glass)] bg-base px-3.5 py-2.5 text-label outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
              />
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="t-caption text-label-3">Enter to queue · duplicate check runs automatically</p>
                <button
                  onClick={() => void submitRaw()}
                  disabled={urlBusy || !rawQuery.trim()}
                  className="press rounded-full bg-[var(--tint)] px-5 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  {urlBusy ? "Checking…" : "Download"}
                </button>
              </div>
            </div>

            {dupes && (
              <div
                role="alert"
                className="rounded-2xl border border-[color-mix(in_srgb,var(--warning)_40%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] p-4"
              >
                <p className="t-subheadline font-semibold text-[var(--warning)]">Already in your library</p>
                <ul className="mt-2 space-y-1">
                  {dupes.matches.map((m) => (
                    <li key={m.filename} className="t-footnote truncate text-label-2">
                      {m.song.artist} — {m.song.title} <span className="text-label-3">({m.reason})</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => void submitRaw(true)}
                    className="press rounded-full bg-[color-mix(in_srgb,var(--warning)_22%,transparent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--warning)]"
                  >
                    Download anyway
                  </button>
                  <button onClick={() => setDupes(null)} className="press px-3 py-1.5 text-xs text-label-3">
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mode 3: Local File Upload */}
        {mode === "upload" && (
          <div className="mt-6 rounded-2xl border border-[var(--sep)] bg-surface p-5">
            <UploadPanel onUploaded={onLibraryChanged} />
          </div>
        )}

        {/* Active & Recent Download Queue */}
        {tasks.length > 0 && (
          <div className="mt-8 border-t border-[var(--sep)] pt-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="t-headline text-label">Download Queue ({tasks.length})</h2>
              <button onClick={() => void clearDone()} className="press t-caption text-label-3 hover:text-label">
                Clear finished
              </button>
            </div>
            <ul className="cascade space-y-2" role="list">
              {tasks.map((task, idx) => {
                const style = STATUS_STYLE[task.status] ?? STATUS_STYLE.queued;
                return (
                  <li
                    key={task.id}
                    style={{ ["--i" as string]: Math.min(idx, 12) }}
                    className="rounded-2xl border border-[var(--sep)] bg-surface px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="t-subheadline min-w-0 flex-1 truncate font-medium text-label">{task.query}</p>
                      <span className={`t-caption-2 shrink-0 font-semibold uppercase tracking-wider ${style.cls}`}>
                        {style.glyph} {task.status}
                      </span>
                    </div>
                    <p className="t-caption tabular mt-1 truncate text-label-3">
                      {task.message}
                      {task.speed ? ` · ${task.speed}` : ""}
                      {task.eta ? ` · ETA ${task.eta}` : ""}
                    </p>
                    {task.status === "downloading" && (
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/15">
                        <div
                          className="h-full rounded-full bg-[var(--tint)] transition-[width] duration-200"
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>
                    )}
                    {task.error && <p className="t-caption mt-1 text-[var(--danger)]">✕ {task.error}</p>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
