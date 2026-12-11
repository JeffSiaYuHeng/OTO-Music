'use client';

import { useState } from 'react';
import { api } from '@/lib/client';
import { useLanguage } from '@/lib/i18n';
import { useToast } from './Toast';
import type { DownloadTask } from './types';

interface DuplicateMatch {
  filename: string;
  reason: string;
  song: { title: string; artist: string };
}

interface DownloadPanelProps {
  tasks: DownloadTask[];
  onRefresh: () => void;
}

const STATUS_STYLE: Record<string, { glyph: string; cls: string }> = {
  done: { glyph: '✓', cls: 'text-[var(--success)]' },
  error: { glyph: '✕', cls: 'text-[var(--danger)]' },
  cancelled: { glyph: '—', cls: 'text-label-3' },
  queued: { glyph: '…', cls: 'text-[var(--info)]' },
  downloading: { glyph: '↓', cls: 'text-[var(--info)]' },
  tagging: { glyph: '⟳', cls: 'text-[var(--info)]' },
  running: { glyph: '↓', cls: 'text-[var(--info)]' },
};

/** Download surface — §7.4 in-place loading, §4.5 status colour + glyph. */
export default function DownloadPanel({ tasks, onRefresh }: DownloadPanelProps) {
  const toast = useToast();
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [dupes, setDupes] = useState<{ query: string; matches: DuplicateMatch[] } | null>(null);

  async function submit(force = false) {
    const value = query.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const result = await api<{ duplicates: Record<string, DuplicateMatch[]>; task: DownloadTask | null }>(
        '/api/download',
        { method: 'POST', body: JSON.stringify({ query: value, force }) },
      );
      const keys = Object.keys(result.duplicates);
      if (keys.length > 0) {
        setDupes({ query: value, matches: result.duplicates[keys[0]] });
        return;
      }
      setDupes(null);
      setQuery('');
      toast('Download queued', 'success');
      onRefresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Download failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Download" className="space-y-4">
      <div className="rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
        <label htmlFor="oto-query" className="t-headline mb-2 block">
          {t("dl.title")}
        </label>
        <textarea
          id="oto-query"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={2}
          placeholder={t("dl.batchPlaceholder")}
          className="t-body w-full resize-none rounded-[var(--r-md)] border border-[var(--sep)] bg-surface-2 px-3.5 py-3 outline-none placeholder:text-label-3 focus:border-[var(--tint)]"
        />
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="t-caption text-label-3">{t("dl.batchHint")}</p>
          <button
            onClick={() => void submit()}
            disabled={busy || !query.trim()}
            aria-busy={busy}
            className="press t-body shrink-0 rounded-[var(--r-md)] bg-accent px-4 py-2 font-semibold text-on-accent disabled:opacity-35"
          >
            {busy ? '⟳ …' : t("dl.downloadBtn")}
          </button>
        </div>
      </div>

      {dupes && (
        <div
          role="alert"
          className="rounded-[var(--r-lg)] border border-[color-mix(in_srgb,var(--warning)_40%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] p-4"
        >
          <p className="t-body font-semibold text-[var(--warning)]">
            <span aria-hidden>! </span>Already in your library
          </p>
          <ul className="mt-2 space-y-1">
            {dupes.matches.map((m) => (
              <li key={m.filename} className="t-footnote truncate text-label-2">
                {m.song.artist} — {m.song.title}{' '}
                <span className="text-label-3">({m.reason})</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => void submit(true)}
              className="press t-caption rounded-[var(--r-sm)] bg-[color-mix(in_srgb,var(--warning)_22%,transparent)] px-3 py-1.5 font-semibold text-[var(--warning)]"
            >
              Download anyway
            </button>
            <button onClick={() => setDupes(null)} className="press t-caption rounded-[var(--r-sm)] px-3 py-1.5 text-label-3">
              Cancel
            </button>
          </div>
        </div>
      )}

      <TaskList tasks={tasks} onRefresh={onRefresh} />
    </section>
  );
}

function TaskList({ tasks, onRefresh }: { tasks: DownloadTask[]; onRefresh: () => void }) {
  const toast = useToast();

  async function clearDone() {
    try {
      await api('/api/tasks', { method: 'DELETE' });
      onRefresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Failed to clear', 'error');
    }
  }

  if (tasks.length === 0) {
    return <p className="t-caption text-center text-label-3">No active downloads.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="t-title-3 font-semibold">Downloads</h3>
        <button onClick={() => void clearDone()} className="press t-caption text-label-3 hover:text-label">
          Clear finished
        </button>
      </div>
      <ul className="cascade space-y-2" role="list">
        {tasks.map((task, index) => {
          const style = STATUS_STYLE[task.status] ?? STATUS_STYLE.queued;
          return (
            <li
              key={task.id}
              style={{ ['--i' as string]: Math.min(index, 12) }}
              className="rounded-[var(--r-md)] border border-[var(--sep)] bg-surface px-3.5 py-2.5"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="t-subheadline min-w-0 flex-1 truncate">{task.query}</p>
                <span className={`t-caption-2 shrink-0 font-semibold uppercase tracking-[var(--tracking-caption)] ${style.cls}`}>
                  <span aria-hidden>{style.glyph} </span>
                  {task.status}
                </span>
              </div>
              <p className="t-caption tabular mt-1 truncate text-label-3">
                {task.message}
                {task.speed ? ` · ${task.speed}` : ''}
                {task.eta ? ` · ETA ${task.eta}` : ''}
              </p>
              {task.status === 'downloading' && (
                <div
                  className="mt-1.5 overflow-hidden rounded-[var(--r-pill)] bg-label-4"
                  style={{ height: 'var(--progress-track)' }}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={task.progress}
                  aria-label={`${task.query} progress`}
                >
                  <div
                    className="h-full rounded-[var(--r-pill)] bg-accent transition-[width] duration-[var(--dur-fast)]"
                    style={{ width: `${task.progress}%` }}
                  />
                </div>
              )}
              {task.error && (
                <p className="t-caption mt-1 text-[var(--danger)]">
                  <span aria-hidden>✕ </span>
                  {task.error}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
