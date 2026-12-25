'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { CheckCircle, Info, WarningCircle, XCircle } from '@phosphor-icons/react';

type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  exiting?: boolean;
}

const ToastContext = createContext<(message: string, kind?: ToastKind) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

/** §7.7 — colour is never the only signal: each kind carries a Phosphor icon. */
const KIND: Record<ToastKind, { cls: string }> = {
  success: {
    cls: 'border-[color-mix(in_srgb,var(--success)_42%,transparent)] bg-[color-mix(in_srgb,var(--success)_14%,rgb(24_24_28_/_0.88))] text-[color-mix(in_srgb,var(--success)_85%,white)]',
  },
  error: {
    cls: 'border-[color-mix(in_srgb,var(--danger)_42%,transparent)] bg-[color-mix(in_srgb,var(--danger)_14%,rgb(24_24_28_/_0.88))] text-[color-mix(in_srgb,var(--danger)_85%,white)]',
  },
  warning: {
    cls: 'border-[color-mix(in_srgb,var(--warning)_42%,transparent)] bg-[color-mix(in_srgb,var(--warning)_14%,rgb(24_24_28_/_0.88))] text-[color-mix(in_srgb,var(--warning)_85%,white)]',
  },
  info: {
    cls: 'border-[color-mix(in_srgb,var(--info)_42%,transparent)] bg-[color-mix(in_srgb,var(--info)_14%,rgb(24_24_28_/_0.88))] text-[var(--info)]',
  },
};

function ToastIcon({ kind }: { kind: ToastKind }) {
  switch (kind) {
    case 'success':
      return <CheckCircle weight="fill" className="size-4 shrink-0" aria-hidden />;
    case 'error':
      return <XCircle weight="fill" className="size-4 shrink-0" aria-hidden />;
    case 'warning':
      return <WarningCircle weight="fill" className="size-4 shrink-0" aria-hidden />;
    default:
      return <Info weight="fill" className="size-4 shrink-0" aria-hidden />;
  }
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const push = useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => {
      if (prev.some((t) => !t.exiting && t.message === message && t.kind === kind)) return prev;
      return [...prev, { id, kind, message }];
    });
    setTimeout(() => {
      setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
    }, 3700);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3920);
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4 md:items-end md:pr-6"
        style={{ bottom: 'calc(var(--player-h) + env(safe-area-inset-bottom) + var(--space-5))' }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            style={{
              animation: t.exiting
                ? 'oto-toast-out var(--dur-exit) var(--ease-enter) forwards'
                : 'oto-toast-in var(--dur-enter) var(--ease-overshoot) both',
            }}
            className={`pointer-events-auto flex w-fit max-w-[min(92vw,360px)] items-center gap-2.5 rounded-[var(--r-pill)] border px-4 py-2.5 shadow-2xl backdrop-blur-xl ${KIND[t.kind].cls}`}
          >
            <ToastIcon kind={t.kind} />
            <span className="t-footnote font-medium">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
