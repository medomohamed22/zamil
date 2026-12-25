import { Directory, File, Paths } from "expo-file-system";
import type { ProducedFile } from "@/lib/agent/types";
import { miniAppId } from "@/lib/miniAppId";
import { codeProjectId } from "@/lib/projectFile";
import { studioId } from "@/lib/studioFile";

/**
 * Images and files kept on the phone (app storage). Generated images that
 * arrive inline (data: URLs) are written here so chats keep them.
 */
const mediaDir = new Directory(Paths.document, "media");
const cacheDir = new Directory(Paths.cache, "files");

function ensure(dir: Directory) {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

const EXT: Record<string, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };

/** data:image/…;base64,… → file:// URI in app storage (same id → same file). */
export function persistDataUrl(id: string, dataUrl: string): string {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl);
  if (!m) return dataUrl;
  ensure(mediaDir);
  const file = new File(mediaDir, `${id.replace(/[^\w-]/g, "_")}.${EXT[m[1]] ?? "bin"}`);
  if (!file.exists) file.write(m[2], { encoding: "base64" });
  return file.uri;
}

/** A local file:// image as a data: URL (the server only accepts data: or its own links). */
export function fileToDataUrl(uri: string, mime = "image/webp"): string | null {
  try {
    const f = new File(uri);
    if (!f.exists) return null;
    return `data:${mime};base64,${f.base64Sync()}`;
  } catch {
    return null;
  }
}

/** A file Zamil made whose bytes are kept as a file on the phone, not inside the chat. */
type Kept = ProducedFile & { kept?: string };
export const keptUri = (f: ProducedFile): string | undefined => (f as Kept).kept;
/** Can it still be opened? */
export const hasFile = (f: ProducedFile): boolean => Boolean(f.base64 || f.url || keptUri(f));

/**
 * The chat is written as one text after every change: megabytes of file bytes inside it made each save
 * stop the screen. They go to a file once, and the chat only keeps where it is.
 */
export function keepFile(f: ProducedFile): ProducedFile {
  if (!f.base64 || f.base64.length < 4_000 || miniAppId(f) || studioId(f) || codeProjectId(f)) return f;
  try {
    ensure(mediaDir);
    const file = new File(mediaDir, `f_${(f.id ?? `${f.name}_${f.size}`).replace(/[^\p{L}\p{N}_-]/gu, "_").slice(-80)}.${f.name.split(".").pop() ?? "bin"}`);
    if (!file.exists) file.write(f.base64, { encoding: "base64" });
    return { ...f, base64: "", kept: file.uri } as Kept;
  } catch {
    return f;
  }
}

/** Write base64 bytes to a temporary file (for opening or sharing a generated file). */
export function cacheFile(name: string, base64: string): string {
  ensure(cacheDir);
  const safe = name.replace(/[/\\?%*:|"<>]/g, "_");
  const file = new File(cacheDir, safe);
  if (file.exists) file.delete();
  file.write(base64, { encoding: "base64" });
  return file.uri;
}

export function clearMediaCache() {
  try {
    if (cacheDir.exists) cacheDir.delete();
  } catch {
    // ignore
  }
}

export function mediaDirSize(): number {
  try {
    return (mediaDir.exists ? mediaDir.size ?? 0 : 0) + (cacheDir.exists ? cacheDir.size ?? 0 : 0);
  } catch {
    return 0;
  }
}
