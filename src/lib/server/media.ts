import { randomBytes } from "node:crypto";
/**
 * Generated media storage (Supabase, 30 days) and compression.
 *
 * Images are re-encoded to WebP (max 1536 px, q78) and videos to H.264
 * (CRF 30, max 1280 px wide, faststart) before upload: typically 8–10×
 * smaller, which keeps the free Supabase plan's storage and egress low.
 * Uploads go through the zamil-media Edge Function (it holds the service
 * key); this server only knows a shared secret. Without the two env vars
 * the app keeps working: media then travels inline as data URLs.
 */

import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const MEDIA_TTL_DAYS = 30;

function functionUrl(): string | null {
  return process.env.ZAMIL_MEDIA_FUNCTION_URL?.trim() || null;
}

export function mediaStoreEnabled(): boolean {
  return Boolean(functionUrl() && (process.env.ZAMIL_MEDIA_SECRET ?? "").length >= 32);
}

/** Host of our Supabase project (signed URLs live there). */
function storageHost(): string | null {
  const url = functionUrl();
  try {
    return url ? new URL(url).host : null;
  } catch {
    return null;
  }
}

/** True for a signed URL of our own media bucket (safe to fetch server-side). */
export function isStoredMediaUrl(raw: string): boolean {
  const host = storageHost();
  if (!host) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.host === host && u.pathname.startsWith("/storage/v1/object/sign/zamil-media/");
  } catch {
    return false;
  }
}

/* ---------------------------- Compression ---------------------------- */

export interface CompressedImage {
  bytes: Buffer;
  mime: string;
  width?: number;
  height?: number;
}

export async function compressImage(input: Buffer): Promise<CompressedImage> {
  try {
    const sharp = (await import("sharp")).default;
    const { data, info } = await sharp(input)
      .rotate()
      .resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    // Never make a file bigger.
    if (data.length >= input.length) return { bytes: input, mime: "image/webp" };
    return { bytes: data, mime: "image/webp", width: info.width, height: info.height };
  } catch {
    return { bytes: input, mime: "image/webp" };
  }
}

async function ffmpegPath(): Promise<string | null> {
  try {
    const mod = (await import("ffmpeg-static")) as unknown as { default?: string | null };
    return mod.default ?? null;
  } catch {
    return null;
  }
}

/** Re-encode an MP4; returns the original bytes if ffmpeg is unavailable or fails. */
export async function compressVideo(input: Buffer): Promise<Buffer> {
  const bin = await ffmpegPath();
  if (!bin) return input;
  const dir = await mkdtemp(path.join(tmpdir(), "zamil-v-"));
  try {
    const src = path.join(dir, "in.mp4");
    const out = path.join(dir, "out.mp4");
    await writeFile(src, input);
    await run(
      bin,
      [
        "-y", "-loglevel", "error", "-i", src,
        "-vf", "scale='min(1280,iw)':-2",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "64k",
        out,
      ],
      { timeout: 90_000 },
    );
    const result = await readFile(out);
    return result.length > 0 && result.length < input.length ? result : input;
  } catch {
    return input;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/* ------------------------------ Storage ------------------------------ */

export interface StoredMedia {
  url: string;
  bytes: number;
  expiresAt: string;
}

export async function storeMedia(input: {
  id: string;
  kind: "image" | "video" | "file";
  mime: string;
  bytes: Buffer;
  originalBytes: number;
  signal?: AbortSignal;
}): Promise<StoredMedia> {
  const url = functionUrl();
  const secret = process.env.ZAMIL_MEDIA_SECRET;
  if (!url || !secret) throw new Error("Media storage is not configured.");
  const res = await fetch(`${url}?action=upload`, {
    method: "POST",
    headers: {
      "x-zamil-secret": secret,
      "x-media-id": input.id,
      "x-media-kind": input.kind,
      "x-original-bytes": String(input.originalBytes),
      "Content-Type": input.mime,
    },
    body: new Uint8Array(input.bytes),
    signal: input.signal,
  });
  const data = (await res.json().catch(() => ({}))) as { url?: string; bytes?: number; expires_at?: string; error?: string };
  if (!res.ok || !data.url) throw new Error(`Media upload failed: ${data.error ?? res.status}`);
  return { url: data.url, bytes: data.bytes ?? input.bytes.length, expiresAt: data.expires_at ?? "" };
}

/** Fetch one of our stored images as a data URL (Meta needs the bytes for edits). */
export async function storedImageAsDataUrl(url: string, signal?: AbortSignal): Promise<string> {
  if (!isStoredMediaUrl(url)) throw new Error("Not a stored media URL.");
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(res.status === 400 || res.status === 404 ? "That image has expired (images are kept 30 days)." : `Could not load the image (${res.status}).`);
  const type = (res.headers.get("content-type") ?? "image/webp").split(";")[0];
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > 8_000_000) throw new Error("The image is too large.");
  return `data:${type};base64,${buf.toString("base64")}`;
}

/** Resolve an image ref (data URL or our stored URL) to a data URL for Meta. */
export async function imageRefToDataUrl(ref: string, signal?: AbortSignal): Promise<string> {
  if (ref.startsWith("data:image/")) return ref;
  return storedImageAsDataUrl(ref, signal);
}

/* ------------------------------ Metrics ------------------------------ */

export interface RunMetrics {
  model: string;
  escalated: boolean;
  escalation_reason?: string;
  steps: number;
  prompt_tokens: number;
  cached_tokens: number;
  completion_tokens: number;
  reasoning_tokens: number;
  duration_ms: number;
  tools: string[];
  tool_errors: number;
  images: number;
  files: number;
  error_code?: string;
}

/** Record one agent turn in Supabase (agent_runs). Metadata only; never throws. */
export async function logRun(m: RunMetrics): Promise<void> {
  const url = functionUrl();
  const secret = process.env.ZAMIL_MEDIA_SECRET;
  if (!url || !secret) return;
  try {
    await fetch(`${url}?action=log_run`, {
      method: "POST",
      headers: { "x-zamil-secret": secret, "Content-Type": "application/json" },
      body: JSON.stringify(m),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // Metrics are best-effort.
  }
}

/** Store a generated document for 30 days; on any failure the file stays inline only. */
export async function storeProducedFile<T extends { name: string; mime: string; base64: string; size: number }>(
  file: T,
  signal?: AbortSignal,
): Promise<T & { id?: string; url?: string; expiresAt?: string }> {
  if (!mediaStoreEnabled()) return file;
  try {
    const id = `file_${randomBytes(10).toString("hex")}`;
    const bytes = Buffer.from(file.base64, "base64");
    const stored = await storeMedia({ id, kind: "file", mime: file.mime, bytes, originalBytes: bytes.length, signal });
    return { ...file, id, url: stored.url, expiresAt: stored.expiresAt };
  } catch {
    return file;
  }
}

/* ------------------------------ Share links ------------------------------ */

export interface SharedMessage {
  role: "user" | "agent";
  text: string;
  images?: { url: string; prompt: string }[];
  files?: { name: string; url: string }[];
}

export interface SharedChat {
  title: string;
  messages: SharedMessage[];
  createdAt: string;
  expiresAt: string;
}

/** Keep only safe, small fields: text plus our own stored media (https on our Supabase). */
export function sanitizeShare(raw: unknown): SharedMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: SharedMessage[] = [];
  for (const m of raw.slice(0, 200)) {
    if (!m || typeof m !== "object") continue;
    const r = m as Record<string, unknown>;
    const role = r.role === "user" ? "user" : r.role === "agent" ? "agent" : null;
    if (!role) continue;
    const text = typeof r.text === "string" ? r.text.slice(0, 20_000) : "";
    const images = Array.isArray(r.images)
      ? r.images
          .filter((i): i is { url: string; prompt?: unknown } => !!i && typeof (i as { url?: unknown }).url === "string" && isStoredMediaUrl((i as { url: string }).url))
          .slice(0, 8)
          .map((i) => ({ url: i.url, prompt: typeof i.prompt === "string" ? i.prompt.slice(0, 500) : "" }))
      : [];
    const files = Array.isArray(r.files)
      ? r.files
          .filter((f): f is { url: string; name: string } => !!f && typeof (f as { url?: unknown }).url === "string" && typeof (f as { name?: unknown }).name === "string" && isStoredMediaUrl((f as { url: string }).url))
          .slice(0, 8)
          .map((f) => ({ name: f.name.slice(0, 120), url: f.url }))
      : [];
    if (!text && images.length === 0 && files.length === 0) continue;
    out.push({ role, text, ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) });
  }
  return out;
}

async function callFunction(action: string, init: { body?: unknown; query?: string; signal?: AbortSignal }) {
  const url = functionUrl();
  const secret = process.env.ZAMIL_MEDIA_SECRET;
  if (!url || !secret) throw new Error("Storage is not configured.");
  return fetch(`${url}?action=${action}${init.query ?? ""}`, {
    method: "POST",
    headers: { "x-zamil-secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify(init.body ?? {}),
    signal: init.signal,
    cache: "no-store",
  });
}

export async function createShare(title: string, messages: SharedMessage[], signal?: AbortSignal): Promise<{ id: string; expiresAt: string }> {
  const res = await callFunction("share_create", { body: { title, messages }, signal });
  const data = (await res.json().catch(() => ({}))) as { id?: string; expires_at?: string; error?: string };
  if (!res.ok || !data.id) throw new Error(data.error ?? `share failed (${res.status})`);
  return { id: data.id, expiresAt: data.expires_at ?? "" };
}

export async function getShare(id: string): Promise<SharedChat | null> {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(id)) return null;
  const res = await callFunction("share_get", { query: `&id=${encodeURIComponent(id)}` });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`share read failed (${res.status})`);
  const data = (await res.json()) as { title: string; payload: { messages: SharedMessage[] }; created_at: string; expires_at: string };
  return { title: data.title, messages: sanitizeShare(data.payload?.messages), createdAt: data.created_at, expiresAt: data.expires_at };
}
