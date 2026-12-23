import { pdfPages } from "~/native/pdfPages";
import { api, ApiError } from "./api";
import { API_BASE } from "./config";
import { authHeader } from "./session";

const MAX_UPLOAD = 4 * 1024 * 1024;
const MAX_PAGES = 20;
const BATCH = 3;

export class DocError extends Error {
  constructor(readonly code: "too_large" | "unreadable" | "limit" | "offline") {
    super(code);
  }
}

/**
 * A document's text. Small files are read by the server. A PDF that is too large to
 * upload (or that the server couldn't read) is drawn page by page here and the pictures are read.
 */
export async function readDoc(f: { uri: string; name: string; mime: string; size?: number }, onProgress?: (label: string) => void): Promise<{ text: string; info?: string }> {
  const isPdf = f.mime === "application/pdf" || /\.pdf$/i.test(f.name);
  if ((f.size ?? 0) <= MAX_UPLOAD) {
    const form = new FormData();
    form.append("file", { uri: f.uri, name: f.name, type: f.mime } as unknown as Blob);
    const res = await fetch(`${API_BASE}/api/files/extract`, { method: "POST", body: form, headers: authHeader() }).catch(() => null);
    if (!res) throw new DocError("offline");
    const d = (await res.json().catch(() => ({}))) as { text?: string; info?: string | null };
    if (res.ok && d.text) return { text: d.text, info: d.info ?? undefined };
    if (!isPdf) throw new DocError("unreadable");
  } else if (!isPdf) throw new DocError("too_large");

  const out: string[] = [];
  let total = 0;
  let read = 0;
  try {
    for (let first = 1; first <= MAX_PAGES; first += BATCH) {
      const r = await pdfPages(f.uri, first, Math.min(BATCH, MAX_PAGES - first + 1));
      total = r.pages;
      if (!r.images.length) break;
      onProgress?.(`${first}/${Math.min(total, MAX_PAGES)}`);
      const d = await api<{ text: string }>("/api/files/read-pages", { images: r.images, first }, { timeoutMs: 110_000 });
      out.push(d.text);
      read += r.images.length;
      if (first + BATCH > total) break;
    }
  } catch (e) {
    // What was read before a problem is still useful.
    if (!out.length) throw new DocError(e instanceof ApiError && e.status === 429 ? "limit" : "unreadable");
  }
  if (!out.length) throw new DocError("unreadable");
  return { text: out.join("\n\n"), info: `PDF, ${read < total ? `first ${read} of ${total} pages` : `${total} page${total === 1 ? "" : "s"}`}, read from the pictures` };
}
