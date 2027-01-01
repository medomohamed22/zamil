import { createUploadTask, FileSystemUploadType } from "expo-file-system/legacy";
import { api, ApiError } from "./api";

export const MAX_FILE_BYTES = 48 * 1024 * 1024;

export class DocError extends Error {
  constructor(readonly code: "too_large" | "unsupported" | "unreadable" | "limit" | "offline") {
    super(code);
  }
}

/**
 * Files go to the server exactly as they are: nothing is read or converted on the phone,
 * the AI opens the file itself. After this the message can be sent.
 */
export async function uploadDoc(f: { uri: string; name: string; mime: string; size?: number }, onProgress?: (percent: number) => void, photo = false): Promise<string> {
  if ((f.size ?? 0) > MAX_FILE_BYTES) throw new DocError("too_large");
  try {
    const { id, url } = await api<{ id: string; url: string }>("/api/files/upload", { name: f.name, mime: f.mime, size: f.size || 1, ...(photo ? { photo: true } : {}) });
    const task = createUploadTask(url, f.uri, { httpMethod: "PUT", uploadType: FileSystemUploadType.BINARY_CONTENT, headers: { "Content-Type": "application/octet-stream" } }, (p) => {
      if (p.totalBytesExpectedToSend > 0) onProgress?.(Math.round((p.totalBytesSent / p.totalBytesExpectedToSend) * 100));
    });
    const r = await task.uploadAsync();
    if (!r || r.status >= 300) throw new DocError(r?.status === 413 ? "too_large" : "unreadable");
    return id;
  } catch (e) {
    if (e instanceof DocError) throw e;
    if (e instanceof ApiError) throw new DocError(e.status === 413 ? "too_large" : e.status === 415 ? "unsupported" : e.status === 429 ? "limit" : "unreadable");
    throw new DocError("offline");
  }
}

/** The file's text, read on the server (for later questions and the library). */
export const openDoc = (id: string) => api<{ text: string; info: string | null }>("/api/files/upload", { open: id }, { timeoutMs: 180_000 });

/** Upload and wait for the text. */
export async function readDoc(f: { uri: string; name: string; mime: string; size?: number }, onProgress?: (label: string) => void): Promise<{ text: string; info?: string }> {
  const id = await uploadDoc(f, (p) => onProgress?.(`${p}%`));
  const r = await openDoc(id).catch(() => null);
  if (!r?.text) throw new DocError("unreadable");
  return { text: r.text, info: r.info ?? undefined };
}
