"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";

interface TiltCoverProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Resting scale (e.g. 0.82 when paused in FullscreenPlayer, 1 otherwise). */
  baseScale?: number;
  /** Scale multiplier when hovered (defaults to 1, no zoom). */
  hoverScale?: number;
  /** Maximum tilt angle in degrees (defaults to 7). */
  maxTilt?: number;
}

/**
 * Interactive 3D perspective tilt + specular sheen for album covers on hover,
 * matching the physical vinyl/sleeve feel without affecting touch scrolling.
 */
export default function TiltCover({
  children,
  className = "",
  style,
  baseScale = 1,
  hoverScale = 1,
  maxTilt = 4.5,
}: TiltCoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; gx: number; gy: number; active: boolean }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    active: false,
  });

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const nx = Math.max(-0.5, Math.min(0.5, px - 0.5));
    const ny = Math.max(-0.5, Math.min(0.5, py - 0.5));
    setTilt({
      rx: -ny * maxTilt * 2,
      ry: nx * maxTilt * 2,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true,
    });
  };

  const handleLeave = () => {
    setTilt((prev) => (prev.active ? { rx: 0, ry: 0, gx: 50, gy: 50, active: false } : prev));
  };

  const scale = tilt.active ? baseScale * hoverScale : baseScale;

  return (
    <div
      ref={ref}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={`relative will-change-transform ${className}`}
      style={{
        ...style,
        transform: `perspective(1000px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) scale3d(${scale.toFixed(4)}, ${scale.toFixed(4)}, 1)`,
        transition: tilt.active
          ? "transform 180ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 300ms ease"
          : "transform 720ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 720ms ease",
      }}
    >
      {children}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-500 ease-out"
        style={{
          opacity: tilt.active ? 1 : 0,
          background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.05) 38%, transparent 68%)`,
          mixBlendMode: "screen",
        }}
      />
    </div>
  );
}
