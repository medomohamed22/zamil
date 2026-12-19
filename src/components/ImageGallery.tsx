"use client";

import { useEffect, useState } from "react";
import type { ProducedImage, ProducedVideo } from "@/lib/agent/types";
import { t, type UILang } from "@/lib/i18n";
import { Icon, type IconName } from "./icons";
import { MarkupCanvas } from "./MarkupCanvas";
import { ImageViewer } from "./Lightbox";

export type ImageAction = "edit" | "reference" | "variations" | "markup";
export type OnImageAction = (img: ProducedImage, action: ImageAction, file?: File) => void;

async function shareImage(img: ProducedImage) {
  try {
    const blob = await (await fetch(img.url)).blob();
    const file = new File([blob], `zamil-${img.id}.${extOf(img.mime)}`, { type: img.mime });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Zamil" });
      return;
    }
  } catch {
    // Cancelled or unsupported: fall back to download.
  }
  download(img);
}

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

/** Full-screen viewer with actions (see ImageViewer for zoom and close). */
function Lightbox({
  img,
  lang,
  onClose,
  onAction,
}: {
  img: ProducedImage;
  lang: UILang;
  onClose: () => void;
  onAction?: OnImageAction;
}) {
  const [marking, setMarking] = useState(false);
  const act = (action: ImageAction, file?: File) => {
    onAction?.(img, action, file);
    onClose();
  };
  const btn = (icon: IconName, label: string, onClick: () => void, primary = false) => (
    <button
      key={label}
      type="button"
      onClick={onClick}
      className={`flex min-h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition active:scale-95 ${
        primary ? "bg-white text-black" : "bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
      }`}
    >
      <Icon name={icon} className="h-4 w-4" />
      {label}
    </button>
  );
  return (
    <ImageViewer
      src={img.url}
      alt={img.prompt}
      caption={img.prompt}
      lang={lang}
      onClose={marking ? () => setMarking(false) : onClose}
      overlay={
        marking ? (
          <MarkupCanvas src={img.url} lang={lang} onCancel={() => setMarking(false)} onDone={(file) => act("markup", file)} />
        ) : undefined
      }
      actions={
        <>
          {btn("download", t(lang, "download"), () => download(img), true)}
          {onAction && btn("pen", t(lang, "editImage"), () => act("edit"))}
          {onAction && btn("brush", t(lang, "markArea"), () => setMarking(true))}
          {onAction && btn("image", t(lang, "useAsReference"), () => act("reference"))}
          {onAction && btn("sparkle", t(lang, "variations"), () => act("variations"))}
          {btn("share", t(lang, "share"), () => void shareImage(img))}
        </>
      }
    />
  );
}

/** Calm progress for an image being made (typical render ≈ 15 s): rotating
 *  status words and a bar that eases toward 95% until the image arrives. */
function Progress({ lang }: { lang: UILang }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setElapsed((v) => v + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const words =
    lang === "ar"
      ? ["بيرسم الفكرة…", "بيضيف التفاصيل…", "بيظبط الألوان والإضاءة…", "لمسات أخيرة…"]
      : ["Sketching the idea…", "Adding details…", "Balancing light and color…", "Final touches…"];
  const word = words[Math.min(words.length - 1, Math.floor(elapsed / 4))];
  const pct = Math.round(95 * (1 - Math.exp(-elapsed / 9)));
  return (
    <>
      <span key={word} className="zamil-swap text-xs font-medium" dir="auto">
        {word}
      </span>
      <div className="absolute inset-x-4 bottom-4 h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
        <div className="h-full rounded-full bg-black/70 transition-[width] duration-1000 ease-out dark:bg-white/80" style={{ width: `${Math.max(4, pct)}%` }} />
      </div>
    </>
  );
}

/** Generated images under a reply, with shimmering placeholders while they render. */
export function ImageGallery({
  images,
  pending,
  lang,
  onAction,
}: {
  images: ProducedImage[];
  pending: Pending[];
  lang: UILang;
  onAction?: OnImageAction;
}) {
  const [open, setOpen] = useState<ProducedImage | null>(null);
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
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
          className="animate-zamil-pop relative w-full max-w-sm overflow-hidden rounded-2xl border border-black/5 bg-neutral-100 dark:border-white/10 dark:bg-neutral-900"
        >
          <div className="zamil-aurora absolute -inset-1/4" aria-hidden="true" />
          <div className="animate-zamil-shimmer absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/5" aria-hidden="true" />
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-4 text-center text-neutral-600 dark:text-neutral-300">
            <span className="zamil-breathe flex h-11 w-11 items-center justify-center rounded-full bg-white/80 shadow-sm dark:bg-black/50">
              <Icon name="sparkle" className="h-5 w-5" />
            </span>
            <Progress lang={lang} />
          </div>
        </div>
      ))}
      {images.map((img) =>
        img.url && !broken.has(img.id) ? (
          <figure key={img.id} className="zamil-reveal group relative w-full max-w-sm">
            <button type="button" onClick={() => setOpen(img)} className="block w-full" aria-label={t(lang, "viewImage")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL from the image model */}
              <img
                src={img.url}
                alt={img.prompt}
                width={img.width}
                height={img.height}
                onError={() => setBroken((prev) => new Set(prev).add(img.id))}
                onLoad={() => setLoaded((prev) => new Set(prev).add(img.id))}
                className={`h-auto w-full rounded-xl border border-black/10 transition-[filter] duration-700 dark:border-white/10 ${
                  loaded.has(img.id) ? "blur-0" : "blur-xl"
                }`}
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
      {open && <Lightbox img={open} lang={lang} onClose={() => setOpen(null)} onAction={onAction} />}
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
