"use client";

/** Files go to the server as they are; nothing is read or converted on the device. */
import { isBeta } from "@/lib/edition";
import { piAuthHeader } from "./pi";

export const MAX_FILE_BYTES = (isBeta() ? 48 : 40) * 1024 * 1024;
export type ReadErrorCode = "too_large" | "unsupported" | "unreadable" | "limit";
export class ReadError extends Error {
  constructor(readonly code: ReadErrorCode) {
    super(code);
  }
}

async function call<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/files/upload", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) }).catch(() => null);
  if (!res?.ok) throw new ReadError(res?.status === 413 ? "too_large" : res?.status === 415 ? "unsupported" : res?.status === 429 ? "limit" : "unreadable");
  return (await res.json()) as T;
}

/** Upload the original; after this the message can be sent. */
export async function uploadFile(file: File, onProgress?: (percent: number) => void, photo = false): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new ReadError("too_large");
  const { id, url } = await call<{ id: string; url: string }>({ name: file.name, mime: file.type, size: file.size, ...(photo ? { photo } : {}) });
  await new Promise<void>((ok, fail) => {
    // fetch can't report upload progress.
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", "application/octet-stream");
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    x.onload = () => (x.status < 300 ? ok() : fail(new ReadError("unreadable")));
    x.onerror = () => fail(new ReadError("unreadable"));
    x.send(file);
  });
  return id;
}

/** The file's text, read on the server. */
export const openFile = (id: string) => call<{ text: string; info: string | null; seen: boolean }>({ open: id });

/** Upload and wait for the text (library, projects). */
export async function readFileText(file: File, onProgress?: (label: string) => void): Promise<{ text: string; info?: string }> {
  const id = await uploadFile(file, (p) => onProgress?.(`${p}%`));
  const r = await openFile(id);
  if (!r.text) throw new ReadError("unreadable");
  return { text: r.text, info: r.info ?? undefined };
}

/** A link to a file made on this device, for browsers that only download from the web (kept about a day). */
export async function shareLink(blob: Blob, name: string): Promise<string> {
  if (blob.size > MAX_FILE_BYTES) throw new ReadError("too_large");
  const { id, url } = await call<{ id: string; url: string }>({ name, mime: blob.type, size: blob.size, made: true });
  const put = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: blob });
  if (!put.ok) throw new ReadError("unreadable");
  return (await call<{ url: string }>({ link: id })).url;
}

/** Upload a document and hand back its text with its file id (Zamil for Windows). */
export async function attachUploadLink(file: File): Promise<string> {
  const id = await uploadFile(file);
  const r = await openFile(id);
  return `file id: ${id}${r.info ? ` (${r.info})` : ""}\n${r.text || "(no readable text)"}`;
}
