"use client";

/** A document's text: read on the server when small, on this device when large or scanned. */
import { piAuthHeader } from "./pi";

const MAX_UPLOAD = 4 * 1024 * 1024;
/** PDFs are read on the device when they are too large to upload. */
export const MAX_PDF_BYTES = 40 * 1024 * 1024;

export class ReadError extends Error {
  constructor(readonly code: "too_large" | "unreadable", message = "") {
    super(message);
  }
}

export async function readFileText(file: File, onProgress?: (label: string) => void): Promise<{ text: string; info?: string }> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const here = async () => {
    const { readPdfLocally } = await import("./localPdf");
    const r = await readPdfLocally(file, (page, pages) => onProgress?.(`${page}/${pages}`)).catch(() => null);
    if (!r?.text.replace(/--- page \d+ ---/g, "").trim()) throw new ReadError("unreadable");
    return r;
  };
  if (file.size > MAX_UPLOAD) {
    if (isPdf && file.size <= MAX_PDF_BYTES) return here();
    throw new ReadError("too_large");
  }
  let data: { text?: string; info?: string | null; message?: string; error?: string } = {};
  try {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/files/extract", { method: "POST", body: form, headers: piAuthHeader() });
    data = (await res.json()) as typeof data;
    if (res.ok && data.text) return { text: data.text, info: data.info ?? undefined };
  } catch {
    throw new ReadError("unreadable");
  }
  if (isPdf && data.error === "empty") return here();
  throw new ReadError("unreadable", data.message);
}
