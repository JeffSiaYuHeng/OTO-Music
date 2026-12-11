'use client';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import type { Song } from './types';

/** §7.6 Sheet container: 28px top radius, enter 380ms / exit 200ms. */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full max-w-md rounded-t-[var(--r-2xl)] border border-[var(--sep)] bg-surface p-5 sm:rounded-[var(--r-xl)]"
        style={{ animation: 'oto-sheet-in var(--dur-enter) var(--ease-enter)' }}
      >
        <div aria-hidden className="mx-auto mb-4 h-1 w-9 rounded-[var(--r-pill)] bg-label-4 sm:hidden" />
        <div className="mb-4 flex items-center justify-between">
          <h2 className="t-title-3 font-semibold">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            className="hit-44 press rounded-[var(--r-sm)] px-2 py-1 text-label-2 hover:text-label"
          >
            ✕
          </button>
        </div>
        {children}
      </div>

      <style>{`
        @keyframes oto-sheet-in {
          from { opacity: 0; transform: translateY(24px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          @keyframes oto-sheet-in { from { opacity: 0 } to { opacity: 1 } }
        }
      `}</style>
    </div>
  );
}

export function EditModal({
  song,
  onClose,
  onSaved,
}: {
  song: Song;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useLanguage();
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [album, setAlbum] = useState(song.album === 'Unknown Album' ? '' : song.album);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const valid = title.trim().length > 0 && artist.trim().length > 0;

  async function save() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/edit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: `${song.id}.mp3`, title, artist, album }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? 'Save failed');
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t("modal.editSongTitle")} onClose={onClose}>
      <div className="space-y-3">
        <Field label={t("modal.fieldTitle")} value={title} onChange={setTitle} required invalid={!title.trim()} />
        <Field label={t("modal.fieldArtist")} value={artist} onChange={setArtist} required invalid={!artist.trim()} />
        <Field label={t("modal.fieldAlbum")} value={album} onChange={setAlbum} />
        {error && (
          <p role="alert" className="t-caption text-[var(--danger)]">
            ✕ {error}
          </p>
        )}
        {/* §7.2 primary role — the single emphasised action in this sheet */}
        <button
          onClick={() => void save()}
          disabled={busy || !valid}
          aria-busy={busy}
          className="press t-body w-full rounded-[var(--r-md)] bg-accent py-2.5 font-semibold text-on-accent disabled:opacity-35"
        >
          {busy ? '⟳ …' : t("common.save")}
        </button>
      </div>
    </Modal>
  );
}

function Field({
  label,
  value,
  onChange,
  required,
  invalid,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  invalid?: boolean;
}) {
  return (
    <label className="block">
      <span className="t-caption mb-1 block text-label-2">
        {label}
        {required && <span className="text-[var(--danger)]"> *</span>}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={invalid || undefined}
        className={`t-body w-full rounded-[var(--r-md)] border bg-surface-2 px-3 py-2 outline-none focus:border-[var(--tint)] ${
          invalid ? 'border-[var(--danger)]' : 'border-[var(--sep)]'
        }`}
      />
    </label>
  );
}

export function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger,
  onCancel,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useLanguage();
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="t-body text-label-2">{message}</p>
      <div className="mt-5 flex gap-2">
        <button onClick={onCancel} className="press t-body flex-1 rounded-[var(--r-md)] border border-[var(--sep)] py-2.5">
          {t("common.cancel")}
        </button>
        {/* §7.2: destructive is danger TEXT, never a primary fill */}
        <button
          onClick={onConfirm}
          className={`press t-body flex-1 rounded-[var(--r-md)] border py-2.5 font-semibold ${
            danger
              ? 'border-[color-mix(in_srgb,var(--danger)_50%,transparent)] text-[var(--danger)]'
              : 'border-transparent bg-accent text-on-accent'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
