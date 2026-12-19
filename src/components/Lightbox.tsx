"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const MIN = 1;
const MAX = 5;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Full-screen image viewer, rendered in a portal on <body> (so no parent
 * transform can trap it). Zoom: double tap/click, pinch, mouse wheel or the
 * +/− buttons; drag to pan while zoomed. Escape or the close button exits.
 */
export function ImageViewer({
  src,
  alt,
  caption,
  lang,
  onClose,
  actions,
  overlay,
}: {
  src: string;
  alt: string;
  caption?: string;
  lang: UILang;
  onClose: () => void;
  /** Action buttons shown in the bottom bar. */
  actions?: ReactNode;
  /** Replaces the zoomable image (e.g. the mark-up canvas). */
  overlay?: ReactNode;
}) {
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [showCaption, setShowCaption] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const lastTap = useRef(0);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
      if (e.key === "+" || e.key === "=") zoomTo((s) => s * 1.5);
      if (e.key === "-") zoomTo((s) => s / 1.5);
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  function zoomTo(next: number | ((s: number) => number)) {
    setScale((s) => {
      const v = clamp(typeof next === "function" ? next(s) : next, MIN, MAX);
      if (v === 1) setPos({ x: 0, y: 0 });
      return v;
    });
  }

  function onPointerDown(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale };
      drag.current = null;
    } else {
      drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
      const now = Date.now();
      if (now - lastTap.current < 300) {
        zoomTo(scale > 1 ? 1 : 2.5);
        lastTap.current = 0;
      } else lastTap.current = now;
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      zoomTo((pinch.current.scale * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist);
    } else if (drag.current && scale > 1) {
      setPos({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y });
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) drag.current = null;
  }

  const round =
    "flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20 active:scale-95 disabled:opacity-30";

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t(lang, "imageViewer")} className="animate-zamil-fade fixed inset-0 z-[100] flex flex-col bg-black">
      {/* Top bar: close (start) + zoom (end). */}
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent px-3 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button type="button" onClick={onClose} aria-label={t(lang, "close")} title={t(lang, "close")} className={round}>
          <Icon name="close" className="h-5 w-5" />
        </button>
        {!overlay && (
          <div dir="ltr" className="flex items-center gap-2">
            <button type="button" onClick={() => zoomTo((s) => s / 1.5)} disabled={scale <= MIN} aria-label={t(lang, "zoomOut")} className={round}>
              <Icon name="minus" className="h-5 w-5" />
            </button>
            <span className="min-w-12 text-center text-xs font-semibold tabular-nums text-white/80">{Math.round(scale * 100)}%</span>
            <button type="button" onClick={() => zoomTo((s) => s * 1.5)} disabled={scale >= MAX} aria-label={t(lang, "zoomIn")} className={round}>
              <Icon name="plus" className="h-5 w-5" />
            </button>
          </div>
        )}
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {overlay ?? (
          // eslint-disable-next-line @next/next/no-img-element -- generated image (data/blob/signed URL)
          <img
            src={src}
            alt={alt}
            draggable={false}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onWheel={(e) => zoomTo((s) => s * (e.deltaY < 0 ? 1.15 : 1 / 1.15))}
            style={{
              transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`,
              transition: drag.current || pinch.current ? "none" : "transform 200ms ease-out",
              cursor: scale > 1 ? "grab" : "zoom-in",
            }}
            className="max-h-full max-w-full touch-none select-none object-contain"
          />
        )}
      </div>

      {!overlay && (caption || actions) && (
        <div className="z-10 bg-gradient-to-t from-black via-black/90 to-transparent px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-4">
          {caption && (
            <button
              type="button"
              onClick={() => setShowCaption((v) => !v)}
              dir="auto"
              className={`mx-auto mb-3 w-full max-w-2xl text-center text-xs leading-relaxed text-white/60 ${showCaption ? "" : "line-clamp-2"}`}
            >
              {caption}
            </button>
          )}
          {actions && <div className="mx-auto flex max-w-2xl gap-2 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap sm:justify-center">{actions}</div>}
        </div>
      )}
    </div>,
    document.body,
  );
}
