"use client";

/**
 * Saving images and files, everywhere including Pi Browser.
 *
 * Pi Browser is an in-app (Android WebView-style) browser: its download
 * manager only takes http(s) addresses, so <a download> with blob:/data:
 * links does nothing there. Inside Pi Browser:
 *   1. In-app download: an https address that answers as an attachment
 *      (Supabase `download=`) is loaded in a hidden frame — the browser's own
 *      downloader saves it, without leaving Zamil. Bytes that exist only in
 *      the page are stored first (/api/files/stash) to get such an address.
 *   2. A notice offers "Open in browser" in case nothing was saved.
 *   3. No address possible: the share sheet, else a long-press hint.
 * Elsewhere, the normal download.
 */

import { inPiBrowser, openExternal, piAuthHeader } from "./pi";
import { saveBlob } from "./files";
import { shareLink } from "./readFile";
import { toast } from "./toast";
import type { UILang } from "@/lib/i18n";

const MSG = {
  en: {
    downloading: "Downloading… check your downloads.",
    notSaved: "Not saved? Open in browser",
    external: "Opening in your phone's browser to save it…",
    hintImage: "Press and hold the image, then choose “Save image”.",
    hintFile: "Download isn't available here — open Zamil in your phone's browser to save this file.",
  },
  ar: {
    downloading: "بيتنزل… هتلاقيه في التنزيلات.",
    notSaved: "ما نزلش؟ افتحه في المتصفح",
    external: "بيفتح في متصفح الموبايل عشان يتحفظ…",
    hintImage: "اضغط مطولاً على الصورة واختار «حفظ الصورة».",
    hintFile: "التحميل مش متاح هنا — افتح زميل من متصفح الموبايل عشان تحفظ الملف.",
  },
} as const;

/** A stored (Supabase signed) URL that the server sends as an attachment named `name`. */
export function attachmentUrl(url: string, name: string): string {
  try {
    const u = new URL(url);
    if (u.pathname.includes("/storage/v1/object/sign/") || u.pathname.includes("/storage/v1/object/public/")) {
      u.searchParams.set("download", name);
    }
    return u.toString();
  } catch {
    return url;
  }
}

async function shareFile(blob: Blob, name: string): Promise<boolean> {
  try {
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: "Zamil" });
      return true;
    }
  } catch {
    // Cancelled or unsupported.
  }
  return false;
}

/** Inside the Android app the app itself saves (see components/Embed). */
let appSave: ((name: string, blob: Blob) => Promise<void>) | null = null;
export const setAppSave = (f: typeof appSave) => {
  appSave = f;
};

export async function saveFromApp(opts: {
  name: string;
  lang: UILang;
  /** Stored copy or data/blob URL. */
  url?: string;
  /** Bytes, when there's no URL (or to share). */
  blob?: () => Promise<Blob | null>;
  kind: "image" | "file";
}): Promise<void> {
  const m = MSG[opts.lang];
  const getBlob = async () => {
    if (opts.blob) return opts.blob();
    if (opts.url) {
      try {
        return await (await fetch(opts.url)).blob();
      } catch {
        return null;
      }
    }
    return null;
  };

  if (appSave) {
    const blob = await getBlob();
    if (blob) await appSave(opts.name, blob);
    return;
  }
  if (!inPiBrowser()) {
    const blob = await getBlob();
    if (blob) saveBlob(blob, opts.name);
    else if (opts.url) window.open(opts.url, "_blank", "noopener");
    return;
  }

  let https = opts.url?.startsWith("https://") ? opts.url : null;
  if (!https) {
    const blob = await getBlob();
    if (blob) https = await stash(blob, opts.name);
  }
  if (https) {
    const href = attachmentUrl(https, opts.name);
    downloadInPlace(href);
    toast(m.downloading, 7000, { label: m.notSaved, run: () => void openExternal(href) });
    return;
  }
  const blob = await getBlob();
  if (blob && (await shareFile(blob, opts.name))) return;
  toast(opts.kind === "image" ? m.hintImage : m.hintFile, 5000);
}

/** Load an attachment address in a hidden frame: the browser's downloader takes it, the page stays. */
function downloadInPlace(href: string) {
  const frame = document.createElement("iframe");
  frame.style.display = "none";
  frame.src = href;
  document.body.appendChild(frame);
  setTimeout(() => frame.remove(), 60_000);
}

/** Store bytes that exist only in the page, to get an https address (30 days). */
async function stash(blob: Blob, name: string): Promise<string | null> {
  try {
    if (blob.size > 3_800_000) return await shareLink(blob, name);
    const form = new FormData();
    form.append("file", new File([blob], name, { type: blob.type || "application/octet-stream" }));
    const res = await fetch("/api/files/stash", { method: "POST", body: form, headers: piAuthHeader() });
    const d = (await res.json()) as { url?: string };
    return d.url ?? null;
  } catch {
    return null;
  }
}
