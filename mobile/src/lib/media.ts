import { Directory, File, Paths } from "expo-file-system";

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
