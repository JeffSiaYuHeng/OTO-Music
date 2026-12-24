'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DeviceInfo } from '@/lib/use-active-device';

interface DevicePickerProps {
  devices: DeviceInfo[];
  activeId: string | null;
  deviceId: string;
  onTransfer: (id: string) => void;
  iconOnly?: boolean;
  align?: "right" | "center";
}

function DeviceIcon({ platform, className = "size-3.5 shrink-0" }: { platform?: string; className?: string }) {
  if (platform === 'ios' || platform === 'android') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
        <line x1="10.5" y1="18.2" x2="13.5" y2="18.2" />
      </svg>
    );
  }
  if (platform === 'macos' || platform === 'windows' || platform === 'linux') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3" y="4.5" width="18" height="12" rx="2" />
        <path d="M2 19.5h20" />
      </svg>
    );
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.6 9h16.8M3.6 15h16.8" />
      <path d="M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" />
    </svg>
  );
}

/**
 * Spotify Connect style output picker.
 * Renders the popover in a portal so ancestor `overflow-hidden` (e.g. mobile mini-player) never clips it.
 */
export default function DevicePicker({
  devices,
  activeId,
  deviceId,
  onTransfer,
  iconOnly = false,
  align = "right",
}: DevicePickerProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ bottom: number; right: number; left?: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = useCallback(() => {
    const el = btnRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const bottom = Math.max(12, window.innerHeight - rect.top + 8);
    if (align === 'center') {
      const menuW = 224;
      const centeredLeft = Math.min(
        Math.max(12, rect.left + rect.width / 2 - menuW / 2),
        window.innerWidth - menuW - 12,
      );
      setCoords({ bottom, right: 0, left: centeredLeft });
    } else {
      const right = Math.min(Math.max(12, window.innerWidth - rect.right), window.innerWidth - 236);
      setCoords({ bottom, right });
    }
  }, [align]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        wrapRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, updatePosition]);

  if (devices.length === 0) return null;

  const active = devices.find((d) => d.id === activeId);
  const isThisDevice = activeId === deviceId;

  const menu =
    open && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Playback output"
            className="oto-glass fixed z-[80] w-56 overflow-hidden rounded-[16px] p-1 text-white shadow-2xl"
            style={{
              bottom: coords.bottom,
              ...(coords.left !== undefined ? { left: coords.left } : { right: coords.right }),
              transformOrigin: align === 'center' ? 'bottom center' : 'bottom right',
              animation: 'oto-menu-in 220ms cubic-bezier(0.32, 0.72, 0, 1) both',
            }}
          >
            <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/45">
              Playing on
            </p>
            {devices.map((device) => {
              const isActive = device.id === activeId;
              const isSelf = device.id === deviceId;
              return (
                <button
                  key={device.id}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  onClick={(e) => {
                    e.stopPropagation();
                    onTransfer(device.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left text-[13px] transition-colors ${
                    isActive ? 'bg-white/14 font-semibold text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <DeviceIcon platform={device.platform} className={`size-4 shrink-0 ${isActive ? 'text-[var(--tint-text)]' : 'text-white/70'}`} />
                  <span className="min-w-0 flex-1 truncate">
                    {device.name}
                    {isSelf && <span className="text-white/45"> · this device</span>}
                  </span>
                  {isActive && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </button>
              );
            })}
            {isThisDevice ? null : (
              <p className="mt-1 border-t border-white/10 px-3 py-2 text-[10.5px] leading-snug text-white/45">
                This device is a remote. Audio plays on the device marked above.
              </p>
            )}
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="relative" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Output device: ${active?.name ?? 'this device'}`}
        title={`Output: ${active?.name ?? 'This device'}`}
        className={
          iconOnly
            ? `press grid size-10 place-items-center rounded-full transition-colors ${
                open || !isThisDevice ? 'bg-white/20 text-[var(--tint-text)]' : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`
            : "press flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white"
        }
      >
        <DeviceIcon platform={active?.platform} className={iconOnly ? "size-[18px] shrink-0" : "size-3.5 shrink-0"} />
        {!iconOnly && (
          <>
            <span className="hidden max-w-[90px] truncate sm:inline">{active?.name ?? 'This device'}</span>
            <svg
              className={`size-3 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </>
        )}
      </button>
      {menu}
    </div>
  );
}
