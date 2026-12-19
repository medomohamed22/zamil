"use client";

import { useEffect, useRef, useState } from "react";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

/**
 * Draw over part of an image (red brush). "Done" returns a PNG of the image
 * with the marks burned in, so the model can see which area to change.
 */
export function MarkupCanvas({
  src,
  lang,
  onDone,
  onCancel,
}: {
  src: string;
  lang: UILang;
  onDone: (file: File) => void;
  onCancel: () => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<{ x: number; y: number }[][]>([]);
  const drawing = useRef(false);
  const [hasMarks, setHasMarks] = useState(false);
  const [localSrc, setLocalSrc] = useState<string | null>(src.startsWith("http") ? null : src);

  // Remote images are fetched to a blob URL so the canvas is not tainted.
  useEffect(() => {
    if (!src.startsWith("http")) return;
    let url: string | null = null;
    fetch(src)
      .then((r) => r.blob())
      .then((b) => {
        url = URL.createObjectURL(b);
        setLocalSrc(url);
      })
      .catch(() => setLocalSrc(src));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [src]);

  function redraw() {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    paint(ctx, c.width, c.height);
  }

  function paint(ctx: CanvasRenderingContext2D, w: number, h: number) {
    ctx.strokeStyle = "rgba(255, 0, 0, 0.55)";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(8, w * 0.045);
    for (const s of strokes.current) {
      ctx.beginPath();
      s.forEach((p, i) => (i ? ctx.lineTo(p.x * w, p.y * h) : ctx.moveTo(p.x * w, p.y * h)));
      if (s.length === 1) ctx.lineTo(s[0].x * w + 0.1, s[0].y * h);
      ctx.stroke();
    }
  }

  function sync() {
    const img = imgRef.current;
    const c = canvasRef.current;
    if (!img || !c) return;
    c.width = img.clientWidth;
    c.height = img.clientHeight;
    redraw();
  }

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }

  async function finish() {
    const img = imgRef.current;
    if (!img) return;
    const out = document.createElement("canvas");
    out.width = img.naturalWidth;
    out.height = img.naturalHeight;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    paint(ctx, out.width, out.height);
    const blob = await new Promise<Blob | null>((res) => out.toBlob(res, "image/png"));
    if (blob) onDone(new File([blob], "marked.png", { type: "image/png" }));
  }

  return (
    <div className="flex max-h-full flex-col items-center px-3">
      <p className="mb-2 text-center text-sm text-white/80">{t(lang, "markHint")}</p>
      <div className="relative">
        {localSrc && (
          // eslint-disable-next-line @next/next/no-img-element -- local blob/data URL for drawing
          <img ref={imgRef} src={localSrc} alt="" onLoad={sync} className="max-h-[70dvh] max-w-full select-none rounded-lg object-contain" draggable={false} />
        )}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            strokes.current.push([point(e)]);
            setHasMarks(true);
            redraw();
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            strokes.current[strokes.current.length - 1].push(point(e));
            redraw();
          }}
          onPointerUp={() => {
            drawing.current = false;
          }}
        />
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => void finish()} disabled={!hasMarks} className="flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-black disabled:opacity-40">
          <Icon name="check" className="h-4 w-4" />
          {t(lang, "markDone")}
        </button>
        <button
          type="button"
          onClick={() => {
            strokes.current = [];
            setHasMarks(false);
            redraw();
          }}
          className="min-h-10 rounded-xl border border-white/30 px-4 text-sm font-semibold text-white"
        >
          {t(lang, "clear")}
        </button>
        <button type="button" onClick={onCancel} className="min-h-10 rounded-xl border border-white/30 px-4 text-sm font-semibold text-white">
          {t(lang, "close")}
        </button>
      </div>
    </div>
  );
}
