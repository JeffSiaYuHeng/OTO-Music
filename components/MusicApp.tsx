'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, setAccessKey, getAccessKey } from '@/lib/client';
import { ToastProvider, useToast } from './Toast';
import SongGrid from './SongGrid';
import DownloadPanel from './DownloadPanel';
import UploadPanel from './UploadPanel';
import Player from './Player';
import { EditModal, ConfirmModal } from './Modals';
import type { DownloadTask, Song } from './types';

type Tab = 'library' | 'download';

interface MusicAppProps {
  initialSongs: Song[];
  binaries: Record<string, string | null>;
  generatedAt: number;
  authRequired: boolean;
  initialKey: string;
}

export default function MusicApp(props: MusicAppProps) {
  return (
    <ToastProvider>
      <Shell {...props} />
    </ToastProvider>
  );
}

function Shell({ initialSongs, binaries, generatedAt, authRequired, initialKey }: MusicAppProps) {
  const toast = useToast();
  const [hasKey, setHasKey] = useState(false);
  const [tab, setTab] = useState<Tab>('library');
  const [songs, setSongs] = useState<Song[]>(initialSongs);
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [editing, setEditing] = useState<Song | null>(null);
  const [deleting, setDeleting] = useState<Song | null>(null);
  const [syncedAt, setSyncedAt] = useState(generatedAt);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Adopt ?key= once, then strip it from the address bar so it is not left in
  // history, bookmarks or a screenshot.
  useEffect(() => {
    if (!initialKey) {
      setHasKey(Boolean(getAccessKey()));
      return;
    }
    setAccessKey(initialKey);
    setHasKey(true);
    const url = new URL(window.location.href);
    url.searchParams.delete('key');
    window.history.replaceState({}, '', url.pathname + url.search);
  }, [initialKey]);

  const refreshLibrary = useCallback(async () => {
    try {
      const catalog = await api<{ songs: Song[]; generatedAt: number }>('/api/songs?refresh=1');
      setSongs(catalog.songs);
      setSyncedAt(catalog.generatedAt);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Failed to refresh library', 'error');
    }
  }, [toast]);

  const refreshTasks = useCallback(async () => {
    try {
      const result = await api<{ tasks: DownloadTask[] }>('/api/tasks');
      setTasks(result.tasks);
    } catch {
      /* transient */
    }
  }, []);

  // Poll while anything is in flight; stop when everything settled.
  useEffect(() => {
    const active = tasks.some((t) => t.status === 'queued' || t.status === 'downloading' || t.status === 'tagging');
    if (!active) {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }
    if (pollRef.current) return;
    pollRef.current = setInterval(() => {
      void refreshTasks();
    }, 1200);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [tasks, refreshTasks]);

  // When a download completes, pull the new library once.
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const prevDone = useRef(doneCount);
  useEffect(() => {
    if (doneCount > prevDone.current) void refreshLibrary();
    prevDone.current = doneCount;
  }, [doneCount, refreshLibrary]);

  const queue = useMemo(() => songs, [songs]);
  const current = currentIndex >= 0 ? songs[currentIndex] : undefined;

  function play(song: Song) {
    const idx = songs.findIndex((s) => s.id === song.id);
    if (idx >= 0) setCurrentIndex(idx);
  }

  async function handleDelete(song: Song) {
    try {
      await api('/api/delete', { method: 'POST', body: JSON.stringify({ filename: `${song.id}.mp3` }) });
      toast('Deleted', 'success');
      setDeleting(null);
      await refreshLibrary();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Delete failed', 'error');
    }
  }

  async function handleEnrich(song: Song) {
    try {
      const result = await api<{ applied: boolean; candidates: unknown[] }>('/api/enrich', {
        method: 'POST',
        body: JSON.stringify({ filename: `${song.id}.mp3`, apply: true }),
      });
      toast(result.applied ? 'Metadata updated' : 'No confident match found', result.applied ? 'success' : 'info');
      if (result.applied) await refreshLibrary();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Enrich failed', 'error');
    }
  }

  const missingBinaries = Object.entries(binaries).filter(([, v]) => !v).map(([k]) => k);
  const currentId = current?.id;

  return (
    <div
      className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4"
      style={{
        paddingTop: 'max(var(--space-6), env(safe-area-inset-top))',
        paddingBottom: 'calc(var(--player-h) + env(safe-area-inset-bottom) + var(--space-6))',
        paddingLeft: 'max(var(--space-4), env(safe-area-inset-left))',
        paddingRight: 'max(var(--space-4), env(safe-area-inset-right))',
      }}
    >
      <header className="mb-5 flex items-end justify-between gap-3">
        <div>
          <p className="t-caption-2 uppercase tracking-[var(--tracking-caption)] text-label-3">OTO</p>
          <h1 className="t-title-1 font-semibold">Music</h1>
          <p className="t-footnote tabular mt-0.5 text-label-3">
            {songs.length} tracks · synced {new Date(syncedAt).toLocaleTimeString()}
          </p>
        </div>
        <button
          onClick={() => void refreshLibrary()}
          className="press t-caption rounded-[var(--r-md)] border border-[var(--sep)] px-3 py-2 text-label-2 hover:border-[var(--sep-glass)]"
        >
          Refresh
        </button>
      </header>

      {authRequired && !hasKey && (
        <p
          role="alert"
          className="t-footnote mb-4 rounded-[var(--r-md)] border border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-3 py-2 text-[var(--warning)]"
        >
          <span aria-hidden>! </span>
          Read-only mode: no access key. Open{' '}
          <code className="font-mono">/?key=&lt;token&gt;</code> once to enable downloads, edits and deletes. The
          token is in <code className="font-mono">.settings.json</code> on the host.
        </p>
      )}

      {missingBinaries.length > 0 && (
        <p role="alert" className="t-footnote mb-4 rounded-[var(--r-md)] border border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-3 py-2 text-[var(--warning)]">
          <span aria-hidden>! </span>Missing binaries: {missingBinaries.join(', ')} — downloads will fail until installed.
        </p>
      )}

      <nav className="mb-5 flex gap-1 rounded-[var(--r-md)] bg-surface-2 p-1" aria-label="Sections">
        {(['library', 'download'] as Tab[]).map((id) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-current={tab === id ? 'page' : undefined}
            className={`press t-body flex-1 rounded-[var(--r-sm)] py-1.5 font-medium capitalize transition-colors duration-[var(--dur-fast)] ${
              tab === id ? 'bg-surface text-label shadow' : 'text-label-2 hover:text-label'
            }`}
          >
            {id}
          </button>
        ))}
      </nav>

      <main className="flex-1">
        {tab === 'library' ? (
          <SongGrid
            songs={songs}
            currentId={currentId}
            onPlay={play}
            onEdit={setEditing}
            onDelete={setDeleting}
            onEnrich={(s) => void handleEnrich(s)}
          />
        ) : (
          <div className="space-y-5">
            <DownloadPanel tasks={tasks} onRefresh={() => void refreshTasks()} />
            <UploadPanel onUploaded={() => void refreshLibrary()} />
          </div>
        )}
      </main>

      <Player queue={queue} currentIndex={currentIndex} onIndexChange={setCurrentIndex} />

      {editing && (
        <EditModal song={editing} onClose={() => setEditing(null)} onSaved={() => void refreshLibrary()} />
      )}
      {deleting && (
        <ConfirmModal
          title="Delete track"
          message={`Delete “${deleting.artist} — ${deleting.title}” from the library? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => void handleDelete(deleting)}
        />
      )}
    </div>
  );
}
