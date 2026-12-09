'use client';

import { useEffect, useRef, useState } from 'react';
import type { DeviceInfo } from '@/lib/use-active-device';

interface DevicePickerProps {
  devices: DeviceInfo[];
  activeId: string | null;
  deviceId: string;
  onTransfer: (id: string) => void;
}

const ICON: Record<string, string> = {
  ios: '📱',
  android: '📱',
  macos: '💻',
  windows: '💻',
  linux: '💻',
  web: '🌐',
};

/**
 * Spotify Connect style output picker.
 *
 * Shows every connected device and lets the user move playback between them.
 * Without this the "one player, many remotes" model is invisible: a user on a
 * phone has no way to know the laptop is the one producing sound.
 */
export default function DevicePicker({ devices, activeId, deviceId, onTransfer }: DevicePickerProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (devices.length === 0) return null;

  const active = devices.find((d) => d.id === activeId);
  const isThisDevice = activeId === deviceId;

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Output device: ${active?.name ?? 'this device'}`}
        className="press flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium text-white/70 hover:bg-white/10 hover:text-white"
      >
        <span aria-hidden>{ICON[active?.platform ?? 'web'] ?? '🌐'}</span>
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
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Playback output"
          className="oto-glass absolute bottom-[calc(100%+8px)] right-0 z-40 w-56 overflow-hidden rounded-[16px] p-1 text-white"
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
                onClick={() => {
                  onTransfer(device.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-[11px] px-3 py-2 text-left text-[13px] transition-colors ${
                  isActive ? 'bg-white/14 font-semibold text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span aria-hidden>{ICON[device.platform] ?? '🌐'}</span>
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
        </div>
      )}
    </div>
  );
}
