"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { piAuthHeader } from "./pi";

/**
 * Reads a PDF too large to upload: its text when it has any, on the device.
 * Otherwise the pages are drawn here and sent as pictures to be read; if that
 * isn't possible, text recognition on the device (Arabic + English) is used.
 */
const MAX_OCR_PAGES = 20;
const MAX_TEXT_PAGES = 400;




export interface LocalPdf {
  text: string;
  info: string;
}

export async function readPdfLocally(file: Blob, onProgress?: (page: number, pages: number) => void, signal?: AbortSignal): Promise<LocalPdf> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, MAX_TEXT_PAGES); i++) {
      const page = await doc.getPage(i);
      const items = (await page.getTextContent()).items;
      pages.push(items.map((x) => ("str" in x ? x.str + (x.hasEOL ? "\n" : " ") : "")).join("").replace(/[ \t]+/g, " ").trim());
      page.cleanup();
    }
    const chars = pages.reduce((n, p) => n + p.length, 0);
    if (chars / Math.max(1, pages.length) >= 25) {
      return { text: pages.map((p, i) => `--- page ${i + 1} ---\n${p}`).join("\n\n"), info: `PDF, ${doc.numPages} pages` };
    }

    const drawn = await readPictures(doc, onProgress, signal).catch(() => null);
    if (drawn) return drawn;

    const { createWorker } = await import("tesseract.js");
    const ocr = await createWorker(["ara", "eng"], 1, { workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr" });
    try {
      const out: string[] = [];
      const n = Math.min(doc.numPages, MAX_OCR_PAGES);
      const canvas = document.createElement("canvas");
      for (let i = 1; i <= n; i++) {
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
        onProgress?.(i, n);
        const page = await doc.getPage(i);
        // About 200 dpi for A4: enough for recognition without filling a phone's memory.
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(2.8, 1700 / base.width) });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvas, viewport }).promise;
        const { data } = await ocr.recognize(canvas);
        out.push(`--- page ${i} ---\n${data.text.replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim()}`);
        page.cleanup();
      }
      canvas.width = canvas.height = 0;
      const more = doc.numPages > n ? `, first ${n} of ${doc.numPages} pages` : `, ${n} page${n === 1 ? "" : "s"}`;
      return { text: out.join("\n\n"), info: `scanned PDF${more}, read by text recognition: some words may be wrong` };
    } finally {
      await ocr.terminate();
    }
  } finally {
    void task.destroy();
  }
}

/** Three pages at a time, so each request stays well under the upload limit. */
const BATCH = 3;

async function readPictures(doc: PDFDocumentProxy, onProgress?: (page: number, pages: number) => void, signal?: AbortSignal): Promise<LocalPdf | null> {
  const n = Math.min(doc.numPages, MAX_OCR_PAGES);
  const out: string[] = [];
  const canvas = document.createElement("canvas");
  try {
    for (let i = 1; i <= n; i += BATCH) {
      onProgress?.(i, n);
      const images: string[] = [];
      for (let k = i; k < Math.min(i + BATCH, n + 1); k++) {
        const page = await doc.getPage(k);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1500 / Math.max(base.width, base.height) });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvas, viewport }).promise;
        images.push(canvas.toDataURL("image/jpeg", 0.8));
        page.cleanup();
      }
      const res = await fetch("/api/files/read-pages", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ images, first: i }), signal });
      const d = (await res.json().catch(() => ({}))) as { text?: string };
      if (!res.ok || !d.text) break;
      out.push(d.text);
    }
  } finally {
    canvas.width = canvas.height = 0;
  }
  if (!out.length) return null;
  const read = Math.min(n, out.length * BATCH);
  return { text: out.join("\n\n"), info: `scanned PDF, ${read < doc.numPages ? `first ${read} of ${doc.numPages} pages` : `${read} page${read === 1 ? "" : "s"}`}, read from the pictures` };
}
