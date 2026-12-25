'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, Check, Desktop, DeviceMobile, Globe } from '@phosphor-icons/react';
import type { DeviceInfo } from '@/lib/use-active-device';

interface DevicePickerProps {
  devices: DeviceInfo[];
  activeId: string | null;
  deviceId: string;
  onTransfer: (id: string) => void;
  iconOnly?: boolean;
  align?: "right" | "center";
}

function DeviceIcon({
  platform,
  active = false,
  className = "size-4 shrink-0",
}: {
  platform?: string;
  active?: boolean;
  className?: string;
}) {
  const weight = active ? 'fill' : 'light';
  if (platform === 'ios' || platform === 'android') {
    return <DeviceMobile weight={weight} className={className} aria-hidden />;
  }
  if (platform === 'macos' || platform === 'windows' || platform === 'linux') {
    return <Desktop weight={weight} className={className} aria-hidden />;
  }
  return <Globe weight={weight} className={className} aria-hidden />;
}

/**
 * Spotify Connect style output picker.
 * Renders the popover in a portal so ancestor `overflow-hidden` (e.g. mobile mini-player) never clips it.
 * Hides the device name at rest and reveals it on hover/open to keep the bar clean.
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
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return;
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
            <div className="space-y-1">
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
                  <DeviceIcon
                    platform={device.platform}
                    active={isActive}
                    className={`size-4 shrink-0 ${isActive ? 'text-[var(--tint-text)]' : 'text-white/70'}`}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {device.name}
                    {isSelf && <span className="text-white/45"> · this device</span>}
                  </span>
                  {isActive && <Check weight="bold" className="size-3.5 shrink-0" />}
                </button>
              );
            })}
            </div>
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
            : "group/dev press flex items-center rounded-full px-2.5 py-1.5 text-[11px] font-medium text-white/75 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/10 hover:text-white"
        }
      >
        <DeviceIcon
          platform={active?.platform}
          active={open || !isThisDevice}
          className={iconOnly ? "size-[19px] shrink-0" : "size-4 shrink-0"}
        />
        {!iconOnly && (
          <>
            <span
              className={`hidden overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] sm:inline-block ${
                open
                  ? 'ml-1.5 mr-1 max-w-[110px] opacity-100'
                  : 'ml-0 mr-0 max-w-0 opacity-0 group-hover/dev:ml-1.5 group-hover/dev:mr-1 group-hover/dev:max-w-[110px] group-hover/dev:opacity-100'
              }`}
            >
              {active?.name ?? 'This device'}
            </span>
            <CaretDown
              weight="light"
              className={`ml-1 size-2.5 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${open ? 'rotate-180' : ''}`}
            />
          </>
        )}
      </button>
      {menu}
    </div>
  );
}
