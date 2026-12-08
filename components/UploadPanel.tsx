'use client';

import { useRef, useState } from 'react';
import { api } from '@/lib/client';
import { useToast } from './Toast';

/** Upload surface — §7.8, §7.3 states. */
export default function UploadPanel({ onUploaded }: { onUploaded: () => void }) {
  const toast = useToast();
  const audioRef = useRef<HTMLInputElement | null>(null);
  const coverRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const audio = audioRef.current?.files?.[0];
    if (!audio) {
      toast('Choose an audio file first', 'error');
      return;
    }
    const data = new FormData();
    data.append('audio', audio);
    if (coverRef.current?.files?.[0]) data.append('cover', coverRef.current.files[0]);
    for (const key of ['title', 'artist', 'album']) {
      const value = (form.elements.namedItem(key) as HTMLInputElement | null)?.value?.trim();
      if (value) data.append(key, value);
    }

    setBusy(true);
    try {
      await api('/api/upload', { method: 'POST', body: data });
      toast('Uploaded', 'success');
      form.reset();
      onUploaded();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Upload failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-[var(--r-lg)] border border-[var(--sep)] bg-surface p-4">
      <h3 className="t-title-3 font-semibold">Upload from device</h3>

      <label className="block">
        <span className="t-caption mb-1 block text-label-2">Audio file</span>
        <input
          ref={audioRef}
          type="file"
          accept="audio/*"
          className="t-caption block w-full text-label-3 file:mr-2 file:rounded-[var(--r-sm)] file:border-0 file:bg-label-4 file:px-3 file:py-1.5 file:text-label"
        />
      </label>

      <label className="block">
        <span className="t-caption mb-1 block text-label-2">Cover image (optional)</span>
        <input
          ref={coverRef}
          type="file"
          accept="image/*"
          className="t-caption block w-full text-label-3 file:mr-2 file:rounded-[var(--r-sm)] file:border-0 file:bg-label-4 file:px-3 file:py-1.5 file:text-label"
        />
      </label>

      <div className="grid grid-cols-3 gap-2">
        <input
          name="title"
          placeholder="Title"
          aria-label="Title"
          className="t-caption rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-2 py-1.5 outline-none focus:border-[var(--tint)]"
        />
        <input
          name="artist"
          placeholder="Artist"
          aria-label="Artist"
          className="t-caption rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-2 py-1.5 outline-none focus:border-[var(--tint)]"
        />
        <input
          name="album"
          placeholder="Album"
          aria-label="Album"
          className="t-caption rounded-[var(--r-sm)] border border-[var(--sep)] bg-surface-2 px-2 py-1.5 outline-none focus:border-[var(--tint)]"
        />
      </div>

      <button
        type="submit"
        disabled={busy}
        aria-busy={busy}
        className="press t-body w-full rounded-[var(--r-md)] border border-[var(--sep)] py-2 font-medium hover:border-[var(--sep-glass)] disabled:opacity-35"
      >
        {busy ? '⟳ Uploading…' : 'Upload'}
      </button>
    </form>
  );
}
