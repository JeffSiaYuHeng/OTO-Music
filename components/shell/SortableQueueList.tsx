"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Song } from "../types";
import { fmtTime } from "@/lib/client";

export type QueueVariant = "drawer" | "mobile" | "fullscreen";

interface SortableQueueListProps {
  items: Song[];
  variant: QueueVariant;
  onSelect: (offset: number) => void;
  onReorder?: (fromOffset: number, toOffset: number) => void;
  onRemove?: (offset: number) => void;
}

interface DragSession {
  pointerId: number;
  fromIndex: number;
  overIndex: number;
  startClientY: number;
  currentClientY: number;
  startScrollTop: number;
  scrollEl: HTMLElement | null;
  rowPitch: number;
  /** Original top/midpoints relative to the scroll content (independent of scrollTop) */
  itemMidpoints: number[];
  started: boolean;
  isFromHandle: boolean;
}

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    if ((oy === "auto" || oy === "scroll") && node.scrollHeight > node.clientHeight + 2) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

export function SortableQueueList({
  items,
  variant,
  onSelect,
  onReorder,
  onRemove,
}: SortableQueueListProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  const sessionRef = useRef<DragSession | null>(null);
  const rafRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const [dragState, setDragState] = useState<{
    fromIndex: number;
    overIndex: number;
    offsetY: number;
    rowPitch: number;
  } | null>(null);

  const stopAutoScroll = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const computeOverIndex = useCallback((s: DragSession): number => {
    const scrollDelta = s.scrollEl ? s.scrollEl.scrollTop - s.startScrollTop : 0;
    const deltaY = s.currentClientY - s.startClientY + scrollDelta;
    const draggedMid = (s.itemMidpoints[s.fromIndex] ?? 0) + deltaY;

    let target = s.fromIndex;
    if (deltaY > 0) {
      for (let i = s.fromIndex + 1; i < s.itemMidpoints.length; i++) {
        if (draggedMid > s.itemMidpoints[i]) target = i;
      }
    } else if (deltaY < 0) {
      for (let i = s.fromIndex - 1; i >= 0; i--) {
        if (draggedMid < s.itemMidpoints[i]) target = i;
      }
    }
    return target;
  }, []);

  const syncVisual = useCallback(
    (s: DragSession) => {
      const scrollDelta = s.scrollEl ? s.scrollEl.scrollTop - s.startScrollTop : 0;
      const offsetY = s.currentClientY - s.startClientY + scrollDelta;
      const overIndex = computeOverIndex(s);
      s.overIndex = overIndex;
      setDragState({
        fromIndex: s.fromIndex,
        overIndex,
        offsetY,
        rowPitch: s.rowPitch,
      });
    },
    [computeOverIndex],
  );

  const runAutoScroll = useCallback(() => {
    const s = sessionRef.current;
    if (!s || !s.started || !s.scrollEl) {
      rafRef.current = null;
      return;
    }
    const rect = s.scrollEl.getBoundingClientRect();
    const edge = 48;
    let speed = 0;
    if (s.currentClientY < rect.top + edge) {
      speed = -Math.ceil(((rect.top + edge - s.currentClientY) / edge) * 10);
    } else if (s.currentClientY > rect.bottom - edge) {
      speed = Math.ceil(((s.currentClientY - (rect.bottom - edge)) / edge) * 10);
    }

    if (speed !== 0) {
      const prev = s.scrollEl.scrollTop;
      s.scrollEl.scrollTop += speed;
      if (s.scrollEl.scrollTop !== prev) {
        syncVisual(s);
      }
    }
    rafRef.current = requestAnimationFrame(runAutoScroll);
  }, [syncVisual]);

  const finishDrag = useCallback(
    (commit: boolean) => {
      stopAutoScroll();
      const s = sessionRef.current;
      sessionRef.current = null;
      setDragState(null);
      if (!s) return;

      if (s.started) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 80);
        if (commit && onReorder && s.overIndex !== s.fromIndex) {
          onReorder(s.fromIndex, s.overIndex);
        }
      }
    },
    [onReorder, stopAutoScroll],
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const s = sessionRef.current;
      if (!s || e.pointerId !== s.pointerId) return;

      s.currentClientY = e.clientY;
      const moved = Math.abs(e.clientY - s.startClientY);

      if (!s.started) {
        // Handle drags start immediately after 2px; mouse row drags require 6px so normal clicks work
        const threshold = s.isFromHandle ? 2 : 6;
        if (moved < threshold) return;
        s.started = true;
        if (s.scrollEl && rafRef.current === null) {
          rafRef.current = requestAnimationFrame(runAutoScroll);
        }
      }

      if (e.cancelable) e.preventDefault();
      syncVisual(s);
    };

    const onPointerUp = (e: PointerEvent) => {
      const s = sessionRef.current;
      if (!s || e.pointerId !== s.pointerId) return;
      finishDrag(true);
    };

    const onPointerCancel = (e: PointerEvent) => {
      const s = sessionRef.current;
      if (!s || e.pointerId !== s.pointerId) return;
      finishDrag(false);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      stopAutoScroll();
    };
  }, [finishDrag, runAutoScroll, stopAutoScroll, syncVisual]);

  const beginSession = useCallback(
    (e: React.PointerEvent, index: number, isFromHandle: boolean) => {
      if (!onReorder || items.length < 2) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      // On touch, only the explicit drag handle starts reordering so list scrolling stays native
      if (!isFromHandle && e.pointerType !== "mouse") return;

      const listEl = listRef.current;
      if (!listEl) return;

      const scrollEl = findScrollParent(listEl);
      const scrollTop = scrollEl ? scrollEl.scrollTop : 0;

      const rects: DOMRect[] = [];
      for (let i = 0; i < items.length; i++) {
        const el = itemRefs.current[i];
        if (el) rects.push(el.getBoundingClientRect());
      }
      if (rects.length !== items.length) return;

      const itemMidpoints = rects.map((r) => r.top + scrollTop + r.height / 2);
      const rowPitch =
        rects.length >= 2
          ? rects[1].top - rects[0].top
          : rects[0].height + (variant === "drawer" ? 2 : 8);

      sessionRef.current = {
        pointerId: e.pointerId,
        fromIndex: index,
        overIndex: index,
        startClientY: e.clientY,
        currentClientY: e.clientY,
        startScrollTop: scrollTop,
        scrollEl,
        rowPitch,
        itemMidpoints,
        started: false,
        isFromHandle,
      };

      if (isFromHandle) {
        e.stopPropagation();
      }
    },
    [items.length, onReorder, variant],
  );

  const handleRowClick = useCallback(
    (idx: number) => {
      if (suppressClickRef.current) return;
      onSelect(idx);
    },
    [onSelect],
  );

  const handleHandleKeyDown = useCallback(
    (e: React.KeyboardEvent, idx: number) => {
      if (!onReorder) return;
      if (e.key === "ArrowUp" && idx > 0) {
        e.preventDefault();
        onReorder(idx, idx - 1);
      } else if (e.key === "ArrowDown" && idx < items.length - 1) {
        e.preventDefault();
        onReorder(idx, idx + 1);
      }
    },
    [items.length, onReorder],
  );

  const isDrawer = variant === "drawer";
  const isMobile = variant === "mobile";
  const isFullscreen = variant === "fullscreen";

  const listClass = isDrawer ? "space-y-0.5" : "space-y-2";

  return (
    <ul ref={listRef} className={listClass} role="list">
      {items.map((item, idx) => {
        const isDragging = dragState?.fromIndex === idx;
        let shiftY = 0;
        if (dragState && !isDragging) {
          const { fromIndex, overIndex, rowPitch } = dragState;
          if (fromIndex < overIndex && idx > fromIndex && idx <= overIndex) {
            shiftY = -rowPitch;
          } else if (fromIndex > overIndex && idx >= overIndex && idx < fromIndex) {
            shiftY = rowPitch;
          }
        }

        const itemStyle: React.CSSProperties = isDragging
          ? {
              transform: `translate3d(0, ${dragState.offsetY}px, 0) scale(1.02)`,
              zIndex: 30,
              position: "relative",
              pointerEvents: "none",
              boxShadow: "0 14px 32px rgba(0,0,0,0.45)",
            }
          : dragState
            ? {
                transform: shiftY !== 0 ? `translate3d(0, ${shiftY}px, 0)` : "translate3d(0, 0, 0)",
                transition: "transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
              }
            : {};

        const rowBaseClass = isDrawer
          ? `group flex items-center gap-1 rounded-[10px] px-1.5 py-1 transition-colors select-none ${
              isDragging ? "bg-white/15 ring-1 ring-white/25" : "hover:bg-white/8"
            }`
          : isMobile
            ? `flex items-center gap-2 rounded-xl p-2 select-none ${
                isDragging ? "bg-white/22 ring-1 ring-white/30" : "bg-white/[0.08]"
              }`
            : `group flex items-center gap-2 rounded-xl p-2 transition-colors select-none ${
                isDragging ? "bg-white/20 ring-1 ring-white/30" : "bg-white/[0.06] hover:bg-white/[0.12]"
              }`;

        const coverSizeClass = isFullscreen
          ? "size-11 rounded-lg"
          : isMobile
            ? "size-10 rounded-lg"
            : "size-10 rounded-[6px]";

        return (
          <li
            key={`${item.id}-${idx}`}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            style={itemStyle}
            onPointerDown={(e) => {
              const target = e.target as HTMLElement | null;
              if (target?.closest("[data-queue-action='true']")) return;
              beginSession(e, idx, false);
            }}
            className={rowBaseClass}
          >
            <button
              type="button"
              onClick={() => handleRowClick(idx)}
              className={`flex min-w-0 flex-1 items-center text-left ${
                isDrawer ? "gap-2.5 px-0.5 py-0.5" : isFullscreen ? "gap-3 p-0.5" : "gap-3"
              }`}
            >
              {item.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.coverUrl}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className={`${coverSizeClass} shrink-0 object-cover pointer-events-none`}
                />
              ) : (
                <span
                  className={`grid ${coverSizeClass} shrink-0 place-items-center ${
                    isDrawer ? "bg-surface-2 text-xs text-label-3" : "bg-white/10 text-white/50"
                  }`}
                >
                  ♪
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={`truncate ${
                    isDrawer
                      ? "text-[13px] font-medium text-label"
                      : "text-sm font-semibold text-white"
                  }`}
                >
                  {item.title}
                </p>
                <p
                  className={`truncate ${
                    isDrawer ? "text-[11.5px] text-label-3" : "text-xs text-white/65"
                  }`}
                >
                  {item.artist}
                  {isDrawer && item.album && item.album !== "Unknown Album" ? ` — ${item.album}` : ""}
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-0.5">
              {onRemove && (
                <button
                  type="button"
                  data-queue-action="true"
                  data-no-sheet-drag="true"
                  onClick={() => onRemove(idx)}
                  aria-label={`Remove ${item.title} from queue`}
                  title="Remove from queue"
                  className={
                    isDrawer
                      ? "press grid size-6 place-items-center rounded-md text-label-3 opacity-0 transition-opacity hover:bg-white/10 hover:text-[var(--danger)] group-hover:opacity-100 group-focus-within:opacity-100"
                      : isMobile
                        ? "press grid size-7 place-items-center rounded-full text-white/55 hover:bg-white/12 hover:text-[var(--danger)]"
                        : "press grid size-7 place-items-center rounded-full text-white/70 opacity-0 transition-opacity hover:bg-white/15 hover:text-[var(--danger)] group-hover:opacity-100 group-focus-within:opacity-100"
                  }
                >
                  <svg
                    width={isDrawer ? "12" : "13"}
                    height={isDrawer ? "12" : "13"}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}

              {isFullscreen && (
                <span className="t-caption-2 tabular pr-1 text-white/55">
                  {fmtTime(item.duration)}
                </span>
              )}

              {onReorder && items.length >= 2 && (
                <button
                  type="button"
                  data-queue-action="true"
                  data-no-sheet-drag="true"
                  onTouchStart={(e) => e.stopPropagation()}
                  onPointerDown={(e) => beginSession(e, idx, true)}
                  onKeyDown={(e) => handleHandleKeyDown(e, idx)}
                  aria-label={`Drag to reorder ${item.title}`}
                  title="Drag to reorder"
                  className={`touch-none cursor-grab active:cursor-grabbing grid place-items-center rounded-md transition-colors ${
                    isDrawer
                      ? "size-6 text-label-3/60 hover:bg-white/10 hover:text-label"
                      : isMobile
                        ? "size-8 text-white/50 active:text-white"
                        : "size-7 text-white/40 hover:bg-white/12 hover:text-white"
                  }`}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  >
                    <line x1="5" y1="7" x2="19" y2="7" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <line x1="5" y1="17" x2="19" y2="17" />
                  </svg>
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
