"use client";

import { useEffect, useState } from "react";
import type { ProducedImage, ProducedVideo } from "@/lib/agent/types";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";

interface Pending {
  id: string;
  width: number;
  height: number;
}

function extOf(mime: string): string {
  return mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : "webp";
}

/** Save a file; cross-origin (stored) URLs are fetched first so the browser downloads instead of navigating. */
async function saveUrl(url: string, name: string) {
  let href = url;
  let revoke = false;
  if (!url.startsWith("data:") && !url.startsWith("blob:")) {
    try {
      href = URL.createObjectURL(await (await fetch(url)).blob());
      revoke = true;
    } catch {
      window.open(url, "_blank", "noopener");
      return;
    }
  }
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (revoke) setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

function download(img: ProducedImage) {
  void saveUrl(img.url, `zamil-${img.id}.${extOf(img.mime)}`);
}

/** Full-screen viewer; Escape or a click outside closes it. */
function Lightbox({ img, lang, onClose }: { img: ProducedImage; lang: UILang; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, "imageViewer")}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-4"
      onClick={onClose}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- data URL from the image model */}
      <img src={img.url} alt={img.prompt} className="max-h-[80dvh] max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
      <p className="mt-3 max-w-2xl text-center text-xs text-white/70" dir="auto">
        {img.prompt}
      </p>
      <div className="mt-3 flex gap-2" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={() => download(img)}
          className="flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-black"
        >
          <Icon name="download" className="h-4 w-4" />
          {t(lang, "download")}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-10 items-center gap-2 rounded-xl border border-white/30 px-4 text-sm font-semibold text-white"
        >
          <Icon name="close" className="h-4 w-4" />
          {t(lang, "close")}
        </button>
      </div>
    </div>
  );
}

/** Generated images under a reply, with shimmering placeholders while they render. */
export function ImageGallery({
  images,
  pending,
  lang,
}: {
  images: ProducedImage[];
  pending: Pending[];
  lang: UILang;
}) {
  const [open, setOpen] = useState<ProducedImage | null>(null);
  // Stored images expire after 30 days; a failed load shows a placeholder.
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  const waiting = pending.filter((p) => !images.some((i) => i.id === p.id));
  if (images.length === 0 && waiting.length === 0) return null;
  const single = images.length + waiting.length === 1;

  return (
    <div className={`mt-2.5 grid gap-2 ${single ? "grid-cols-1" : "grid-cols-2"}`}>
      {waiting.map((p) => (
        <div
          key={p.id}
          role="status"
          aria-label={t(lang, "creatingImage")}
          style={{ aspectRatio: `${p.width} / ${p.height}` }}
          className="relative w-full max-w-sm overflow-hidden rounded-xl bg-neutral-200 dark:bg-neutral-800"
        >
          <div className="animate-zamil-shimmer absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/10" />
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-neutral-500 dark:text-neutral-400">
            <Icon name="image" className="h-7 w-7" />
            <span className="text-xs font-medium" dir="auto">
              {t(lang, "creatingImage")}
            </span>
          </div>
        </div>
      ))}
      {images.map((img) =>
        img.url && !broken.has(img.id) ? (
          <figure key={img.id} className="group relative w-full max-w-sm">
            <button type="button" onClick={() => setOpen(img)} className="block w-full" aria-label={t(lang, "viewImage")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL from the image model */}
              <img
                src={img.url}
                alt={img.prompt}
                width={img.width}
                height={img.height}
                onError={() => setBroken((prev) => new Set(prev).add(img.id))}
                className="animate-zamil-rise h-auto w-full rounded-xl border border-black/10 dark:border-white/10"
              />
            </button>
            <button
              type="button"
              onClick={() => download(img)}
              aria-label={t(lang, "download")}
              className="absolute end-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100"
            >
              <Icon name="download" className="h-4 w-4" />
            </button>
          </figure>
        ) : (
          <div
            key={img.id}
            style={{ aspectRatio: `${img.width ?? 1} / ${img.height ?? 1}` }}
            className="flex w-full max-w-sm items-center justify-center rounded-xl border border-dashed border-black/20 text-xs text-neutral-500 dark:border-white/20"
          >
            {t(lang, "imageUnavailable")}
          </div>
        ),
      )}
      {open && <Lightbox img={open} lang={lang} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Generated videos under a reply, with a progress placeholder while they render. */
export function VideoGallery({
  videos,
  pending,
  lang,
}: {
  videos: ProducedVideo[];
  pending: { id: string; width: number; height: number; progress: number }[];
  lang: UILang;
}) {
  const waiting = pending.filter((p) => !videos.some((v) => v.id === p.id && v.url));
  const [broken, setBroken] = useState<Set<string>>(() => new Set());
  return (
    <div className="mt-2.5 space-y-2">
      {waiting.map((p) => (
        <div
          key={p.id}
          role="status"
          aria-label={t(lang, "creatingVideo")}
          style={{ aspectRatio: `${p.width} / ${p.height}` }}
          className="relative w-full max-w-sm overflow-hidden rounded-xl bg-neutral-200 dark:bg-neutral-800"
        >
          <div className="animate-zamil-shimmer absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/10" />
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-neutral-500 dark:text-neutral-400">
            <Icon name="video" className="h-7 w-7" />
            <span className="text-xs font-medium" dir="auto">
              {t(lang, "creatingVideo")} {p.progress > 0 ? `${p.progress}%` : ""}
            </span>
          </div>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/10 dark:bg-white/10">
            <div className="h-full bg-black transition-all dark:bg-white" style={{ width: `${Math.max(4, p.progress)}%` }} />
          </div>
        </div>
      ))}
      {videos
        .filter((v) => !waiting.some((p) => p.id === v.id))
        .map((v) =>
          v.url && !broken.has(v.id) ? (
            <figure key={v.id} className="w-full max-w-sm">
              <video
                src={v.url}
                onError={() => setBroken((prev) => new Set(prev).add(v.id))}
                controls
                playsInline
                preload="metadata"
                style={{ aspectRatio: `${v.width} / ${v.height}` }}
                className="animate-zamil-rise w-full rounded-xl border border-black/10 bg-black dark:border-white/10"
              >
                <track kind="captions" />
              </video>
              <figcaption className="mt-1 flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                <span className="truncate" dir="auto">
                  {v.prompt}
                </span>
                <button
                  type="button"
                  onClick={() => void saveUrl(v.url as string, `zamil-${v.id}.mp4`)}
                  className="flex shrink-0 items-center gap-1 font-semibold hover:text-black dark:hover:text-white"
                >
                  <Icon name="download" className="h-3.5 w-3.5" />
                  {t(lang, "download")}
                </button>
              </figcaption>
            </figure>
          ) : (
            <div
              key={v.id}
              style={{ aspectRatio: `${v.width} / ${v.height}` }}
              className="flex w-full max-w-sm items-center justify-center rounded-xl border border-dashed border-black/20 text-xs text-neutral-500 dark:border-white/20"
            >
              {t(lang, "videoUnavailable")}
            </div>
          ),
        )}
    </div>
  );
}
