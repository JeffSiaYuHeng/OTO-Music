"use client";

import { useEffect, useRef } from "react";

interface SwipePlayNextRowProps {
  onSwipePlayNext?: () => void;
  label: string;
  className?: string;
  children: React.ReactNode;
}

const LOCK_DX = 12;
const TRIGGER_OFFSET = -62;
const RUBBER_START = -76;
const MAX_OFFSET = -132;

/**
 * Zero-rerender 120fps touch row wrapper for mobile song lists:
 * Swiping left reveals a vibrant "Play Next" tray anchored at `left-full`
 * and queues the track immediately after the current song upon release.
 */
export default function SwipePlayNextRow({
  onSwipePlayNext,
  label,
  className = "",
  children,
}: SwipePlayNextRowProps) {
  const fgRef = useRef<HTMLDivElement | null>(null);
  const trayRef = useRef<HTMLDivElement | null>(null);
  const iconRef = useRef<HTMLSpanElement | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef(0);

  const gestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    lock: "pending" | "horizontal" | "vertical";
    armed: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    lock: "pending",
    armed: false,
  });

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  if (!onSwipePlayNext) {
    return <div className={className}>{children}</div>;
  }

  const clearPendingReset = () => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  const snapBack = () => {
    const fg = fgRef.current;
    const tray = trayRef.current;
    const icon = iconRef.current;
    if (!fg) return;

    fg.style.transition = "transform 280ms cubic-bezier(0.32, 0.72, 0, 1)";
    fg.style.transform = "translate3d(0px, 0, 0)";
    clearPendingReset();
    resetTimerRef.current = window.setTimeout(() => {
      if (fgRef.current) {
        fgRef.current.style.transition = "";
        fgRef.current.style.transform = "";
      }
      if (tray) {
        tray.style.opacity = "0";
      }
      if (icon) {
        icon.style.transform = "scale(0.86)";
      }
      resetTimerRef.current = null;
    }, 290);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    // Leave left-edge system back-swipe untouched
    if (t.clientX < 18) return;

    clearPendingReset();
    gestureRef.current = {
      active: true,
      startX: t.clientX,
      startY: t.clientY,
      lock: "pending",
      armed: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g.active || g.lock === "vertical" || e.touches.length !== 1) return;

    const t = e.touches[0];
    const dx = t.clientX - g.startX;
    const dy = t.clientY - g.startY;

    if (g.lock === "pending") {
      // Prioritize vertical list scrolling immediately
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx) * 0.85) {
        g.lock = "vertical";
        return;
      }
      // Ignore rightward drags
      if (dx > 8) {
        g.lock = "vertical";
        return;
      }
      if (dx < -LOCK_DX && Math.abs(dx) > Math.abs(dy) * 1.2) {
        g.lock = "horizontal";
      } else {
        return;
      }
    }

    const fg = fgRef.current;
    const tray = trayRef.current;
    const icon = iconRef.current;
    if (!fg) return;

    const clampedDx = Math.min(0, dx);
    const offset =
      clampedDx < RUBBER_START
        ? Math.max(MAX_OFFSET, RUBBER_START + (clampedDx - RUBBER_START) * 0.28)
        : clampedDx;

    fg.style.transition = "none";
    fg.style.transform = `translate3d(${offset.toFixed(1)}px, 0, 0)`;

    const nextArmed = offset <= TRIGGER_OFFSET;
    const progress = Math.min(1, Math.abs(offset) / Math.abs(TRIGGER_OFFSET));

    if (tray) {
      tray.style.opacity = nextArmed ? "1" : (0.35 + progress * 0.5).toFixed(2);
      tray.style.backgroundColor = nextArmed ? "var(--tint)" : "rgba(250, 35, 59, 0.55)";
    }
    if (icon) {
      icon.style.transform = nextArmed
        ? "scale(1.14)"
        : `scale(${(0.84 + progress * 0.14).toFixed(2)})`;
    }

    if (nextArmed && !g.armed) {
      try {
        navigator.vibrate?.(10);
      } catch {
        // ignore unsupported devices
      }
    }
    g.armed = nextArmed;
  };

  const finishGesture = (trigger: boolean) => {
    const g = gestureRef.current;
    if (!g.active) return;
    const wasHorizontal = g.lock === "horizontal";
    const wasArmed = g.armed;

    g.active = false;
    g.lock = "pending";
    g.armed = false;

    if (!wasHorizontal) return;

    // Suppress synthetic click after releasing a horizontal swipe
    suppressClickUntilRef.current = performance.now() + 360;
    snapBack();

    if (trigger && wasArmed) {
      onSwipePlayNext();
    }
  };

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (performance.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div
      ref={fgRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={() => finishGesture(true)}
      onTouchCancel={() => finishGesture(false)}
      onClickCapture={handleClickCapture}
      className={`relative touch-pan-y ${className}`}
    >
      {children}

      {/* Right-side Play Next action tray positioned outside right edge at rest */}
      <div
        ref={trayRef}
        aria-hidden
        style={{ opacity: 0 }}
        className="pointer-events-none absolute inset-y-0 left-full flex w-[136px] items-center bg-[var(--tint)] text-white"
      >
        <div className="flex h-full w-[74px] flex-col items-center justify-center gap-0.5 px-1 text-center">
          <span
            ref={iconRef}
            className="grid size-6 place-items-center transition-transform duration-150"
            style={{ transform: "scale(0.86)" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M4 5.5a1 1 0 0 1 1-1h14a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Zm0 13a1 1 0 0 1 1-1h7a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Zm0-6.5a1 1 0 0 1 1-1h7a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Zm11.5-2.1c0-.78.85-1.26 1.52-.85l4.45 2.7c.64.39.64 1.31 0 1.7l-4.45 2.7c-.67.41-1.52-.07-1.52-.85v-5.4Z" />
            </svg>
          </span>
          <span className="max-w-[70px] truncate text-[10px] font-semibold leading-tight tracking-tight text-white">
            {label}
          </span>
        </div>
      </div>
    </div>
  );
}
