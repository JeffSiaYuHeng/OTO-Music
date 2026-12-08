'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';

type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
}

const ToastContext = createContext<(message: string, kind?: ToastKind) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

/** §7.7 — colour is never the only signal: each kind carries a glyph. */
const KIND: Record<ToastKind, { glyph: string; cls: string }> = {
  success: { glyph: '✓', cls: 'border-[color-mix(in_srgb,var(--success)_45%,transparent)] bg-[color-mix(in_srgb,var(--success)_14%,transparent)] text-[color-mix(in_srgb,var(--success)_80%,white)]' },
  error: { glyph: '✕', cls: 'border-[color-mix(in_srgb,var(--danger)_45%,transparent)] bg-[color-mix(in_srgb,var(--danger)_14%,transparent)] text-[color-mix(in_srgb,var(--danger)_80%,white)]' },
  warning: { glyph: '!', cls: 'border-[color-mix(in_srgb,var(--warning)_45%,transparent)] bg-[color-mix(in_srgb,var(--warning)_14%,transparent)] text-[color-mix(in_srgb,var(--warning)_80%,white)]' },
  info: { glyph: 'i', cls: 'border-[color-mix(in_srgb,var(--info)_45%,transparent)] bg-[color-mix(in_srgb,var(--info)_14%,transparent)] text-[var(--info)]' },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => {
      // De-duplicate identical messages of the same kind.
      if (prev.some((t) => t.message === message && t.kind === kind)) return prev;
      return [...prev, { id, kind, message }];
    });
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4"
        style={{ bottom: 'calc(var(--player-h) + env(safe-area-inset-bottom) + var(--space-4))' }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex w-full max-w-sm items-center gap-2 rounded-[var(--r-pill)] border px-4 py-2.5 shadow-lg backdrop-blur-xl ${KIND[t.kind].cls}`}
          >
            <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-full border border-current text-[10px] font-bold">
              {KIND[t.kind].glyph}
            </span>
            <span className="t-footnote">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
