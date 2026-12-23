"use client";

/**
 * Reads a PDF on the user's device: its text when it has any, otherwise the
 * scanned pages are recognised (Arabic + English). Nothing is uploaded and no
 * tokens are spent. Used for scans and for PDFs too large to upload.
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
