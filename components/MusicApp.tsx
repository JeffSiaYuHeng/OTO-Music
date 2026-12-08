'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, setAccessKey, getAccessKey } from '@/lib/client';
import { ToastProvider, useToast } from './Toast';
import Sidebar, { type LibraryView } from './shell/Sidebar';
import TrackList from './shell/TrackList';
import NowPlaying from './shell/NowPlaying';
import PlayBar from './shell/PlayBar';
import AddMusicSheet from './shell/AddMusicSheet';
import { EditModal, ConfirmModal } from './Modals';
import type { DownloadTask, Song } from './types';

interface MusicAppProps {
  initialSongs: Song[];
  playlists: Record<string, string[]>;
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

function Shell({ initialSongs, playlists, binaries, generatedAt, authRequired, initialKey }: MusicAppProps) {
  const toast = useToast();
  const [hasKey, setHasKey] = useState(false);
  const [songs, setSongs] = useState<Song[]>(initialSongs);
  const [syncedAt, setSyncedAt] = useState(generatedAt);
  const [view, setView] = useState<LibraryView>('songs');
  const [playlist, setPlaylist] = useState<string | null>(null);
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [editing, setEditing] = useState<Song | null>(null);
  const [deleting, setDeleting] = useState<Song | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Adopt ?key= once, then strip it so the token does not linger in history.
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

  useEffect(() => {
    const active = tasks.some(
      (t) => t.status === 'queued' || t.status === 'downloading' || t.status === 'tagging',
    );
    if (!active) {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }
    if (pollRef.current) return;
    pollRef.current = setInterval(() => void refreshTasks(), 1200);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [tasks, refreshTasks]);

  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const prevDone = useRef(doneCount);
  useEffect(() => {
    if (doneCount > prevDone.current) void refreshLibrary();
    prevDone.current = doneCount;
  }, [doneCount, refreshLibrary]);

  // The visible queue follows the sidebar selection, so "next" never jumps to a
  // track that is not on screen.
  const queue = useMemo(() => {
    if (!playlist) return songs;
    const ids = new Set(playlists[playlist] ?? []);
    return songs.filter((s) => ids.has(s.id));
  }, [songs, playlists, playlist]);

  const visibleSongs = queue;
  const current = currentIndex >= 0 ? queue[currentIndex] : undefined;
  const isPlayingCurrent = Boolean(current) && playing;

  function play(song: Song) {
    const idx = queue.findIndex((s) => s.id === song.id);
    if (idx >= 0) setCurrentIndex(idx);
  }

  const onTimeUpdate = useCallback((p: number, d: number, isPlaying: boolean) => {
    setProgress(p);
    setDuration(d);
    setPlaying(isPlaying);
  }, []);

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
      const result = await api<{ applied: boolean; bestConfidence: number; candidates: unknown[] }>(
        '/api/enrich',
        { method: 'POST', body: JSON.stringify({ filename: `${song.id}.mp3`, apply: true }) },
      );
      if (result.applied) toast('Metadata updated', 'success');
      else toast(`No confident match (best ${result.bestConfidence}/90)`, 'warning');
      if (result.applied) await refreshLibrary();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Enrich failed', 'error');
    }
  }

  const missingBinaries = Object.entries(binaries).filter(([, v]) => !v).map(([k]) => k);
  const downloadActive = tasks.some((t) => t.status === 'queued' || t.status === 'downloading');

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-base text-label">
      {authRequired && !hasKey && (
        <p
          role="alert"
          className="t-caption shrink-0 border-b border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-1.5 text-[var(--warning)]"
        >
          <span aria-hidden>! </span>
          Read-only: open <code className="font-mono">/?key=&lt;token&gt;</code> once to enable downloads and edits.
        </p>
      )}

      {missingBinaries.length > 0 && (
        <p
          role="alert"
          className="t-caption shrink-0 border-b border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-4 py-1.5 text-[var(--warning)]"
        >
          <span aria-hidden>! </span>
          Missing binaries: {missingBinaries.join(', ')}
        </p>
      )}

      <div className="relative flex min-h-0 flex-1">
        <Sidebar
          songs={songs}
          view={view}
          playlist={playlist}
          onView={setView}
          onPlaylist={(p) => {
            setPlaylist(p);
            if (p) setView('songs');
          }}
          playlists={Object.keys(playlists)}
          onOpenDownload={() => setAddOpen(true)}
          downloadActive={downloadActive}
        />

        <TrackList
          songs={visibleSongs}
          view={view}
          playlist={playlist}
          currentId={current?.id}
          playing={isPlayingCurrent}
          onPlay={play}
          onEdit={setEditing}
          onDelete={setDeleting}
          onEnrich={(s) => void handleEnrich(s)}
          onClearPlaylist={() => setPlaylist(null)}
        />

        <NowPlaying
          song={current}
          playing={isPlayingCurrent}
          progress={progress}
          duration={duration || current?.duration || 0}
          onSeek={(seconds) => {
            // Seeking is owned by the audio element; expose it through a ref-free
            // contract by dispatching a custom event the bar listens to.
            window.dispatchEvent(new CustomEvent('oto:seek', { detail: seconds }));
          }}
          onToggle={() => window.dispatchEvent(new CustomEvent('oto:toggle'))}
          onNext={() => setCurrentIndex((i) => (i + 1 < queue.length ? i + 1 : i))}
          onPrev={() => setCurrentIndex((i) => (i - 1 >= 0 ? i - 1 : i))}
        />
      </div>

      <div className="relative shrink-0" style={{ height: 72 }}>
        <PlayBar
          queue={queue}
          currentIndex={currentIndex}
          onIndexChange={setCurrentIndex}
          onTimeUpdate={onTimeUpdate}
        />
      </div>

      {addOpen && (
        <AddMusicSheet
          tasks={tasks}
          onClose={() => setAddOpen(false)}
          onRefreshTasks={() => void refreshTasks()}
          onLibraryChanged={() => void refreshLibrary()}
        />
      )}
      {editing && <EditModal song={editing} onClose={() => setEditing(null)} onSaved={() => void refreshLibrary()} />}
      {deleting && (
        <ConfirmModal
          title="Delete song"
          message={`Delete “${deleting.artist} — ${deleting.title}” from the library? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => void handleDelete(deleting)}
        />
      )}

      <p className="sr-only">
        Library synced at {new Date(syncedAt).toLocaleString()}
      </p>
    </div>
  );
}
