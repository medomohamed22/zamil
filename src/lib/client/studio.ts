"use client";

/** Talks to Zamil Studio's frame (public/studio): draws, checks and exports on this device. */
import type { ChatFile } from "@/lib/agents";
import { filesOf, studioId, type StudioJob } from "@/lib/studioFile";
import { getBlobs, putBlobs } from "./blobStore";
import { folderFile } from "./desktop";
import { piAuthHeader } from "./pi";
import { rawKey, toBase64 } from "./python";

export const STUDIO_URL = "/studio/runner.html";
export const canUseStudio = () => typeof OffscreenCanvas === "function" && typeof Worker === "function" && typeof createImageBitmap === "function";

export interface StudioAnswer {
  ok: boolean;
  error?: string;
  blob?: Blob;
  ext?: string;
  width?: number;
  height?: number;
  duration?: number;
  sound?: boolean;
  /** Exported without its sound: this device can't write it. */
  silent?: boolean;
  problems?: string[];
  stdout?: string;
  stderr?: string;
  made?: { name: string; data: Uint8Array }[];
}

/** One frame running the studio. */
export class Studio {
  private n = 0;
  private waiting = new Map<number, { done: (r: StudioAnswer) => void; progress?: (p: number) => void }>();
  private ready: Promise<void>;
  constructor(
    readonly frame: HTMLIFrameElement,
    private onError?: (e: string) => void,
    private onFull?: (on: boolean) => void,
  ) {
    this.ready = new Promise((ok) => {
      this.onMessage = (e: MessageEvent) => {
        const d = e.data as { studio?: number; ready?: boolean; id?: number; progress?: number; error?: string; full?: boolean } & StudioAnswer;
        if (!d?.studio || e.source !== frame.contentWindow) return;
        if (d.ready) return ok();
        if (d.full !== undefined) return this.onFull?.(d.full);
        const w = d.id === undefined ? undefined : this.waiting.get(d.id);
        if (!w) return void (d.error && this.onError?.(d.error));
        if (d.progress !== undefined) return w.progress?.(d.progress);
        this.waiting.delete(d.id as number);
        w.done(d);
      };
      window.addEventListener("message", this.onMessage);
    });
  }
  private onMessage: (e: MessageEvent) => void = () => {};
  async ask(op: string, args: Record<string, unknown> = {}, progress?: (p: number) => void): Promise<StudioAnswer> {
    await this.ready;
    const id = ++this.n;
    return new Promise((done) => {
      this.waiting.set(id, { done, progress });
      this.frame.contentWindow?.postMessage({ ...args, id, op }, "*");
    });
  }
  /** Tell the player something that has no answer. */
  tell(op: string, args: Record<string, unknown> = {}) {
    this.frame.contentWindow?.postMessage({ ...args, op }, "*");
  }
  close() {
    window.removeEventListener("message", this.onMessage);
    for (const w of this.waiting.values()) w.done({ ok: false, error: "closed" });
    this.waiting.clear();
  }
}

/** A hidden studio for one piece of work. */
export async function withStudio<T>(work: (s: Studio) => Promise<T>): Promise<T> {
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-scripts");
  f.setAttribute("aria-hidden", "true");
  f.title = "Zamil Studio";
  // Off the screen, not display:none, so the browser gives it full speed.
  f.style.cssText = "position:fixed;left:-9999px;top:0;width:320px;height:320px;border:0;visibility:hidden";
  f.src = STUDIO_URL;
  const s = new Studio(f);
  document.body.appendChild(f);
  try {
    return await work(s);
  } finally {
    s.close();
    f.remove();
  }
}

/** Attached video and sound of this device's chats: file name → attachment id (set by the app). */
let mediaIds: () => Map<string, string> = () => new Map();
export const setMediaIds = (f: typeof mediaIds) => {
  mediaIds = f;
};

/** Keep an attached video or sound file here, under a name no other one has. */
export async function keepMedia(id: string, file: File): Promise<string> {
  const known = mediaIds();
  const dot = file.name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [file.name.slice(0, dot), file.name.slice(dot)] : [file.name, ""];
  let name = file.name;
  for (let i = 2; known.has(name); i++) name = `${base} (${i})${ext}`;
  if (!(await putBlobs([{ id: rawKey(id), url: file }]))) throw new Error("storage");
  return name;
}

/** The job with its files and pictures, ready to hand to the frame. */
export async function packed(job: StudioJob): Promise<Record<string, unknown>> {
  const ids = mediaIds();
  const names = filesOf(job);
  const blobs = await getBlobs(names.map((n) => rawKey(ids.get(n) ?? "")));
  const files = Object.fromEntries(names.map((n) => [n, blobs.get(rawKey(ids.get(n) ?? ""))]).filter(([, b]) => b instanceof Blob));
  // In Zamil for Windows a name can also be a file of the open folder.
  for (const n of names) {
    if (files[n]) continue;
    const f = await folderFile(n);
    if (f) files[n] = f;
  }
  const images: Record<string, ImageBitmap> = {};
  await Promise.all(
    Object.entries(job.images ?? {}).map(async ([id, url]) => {
      try {
        images[id] = await createImageBitmap(await (await fetch(url)).blob());
      } catch {
        // Expired: the scene is drawn without it.
      }
    }),
  );
  return { code: job.code, recipe: job.recipe, files, images };
}

/** The scene of a chat file: inline, or kept on the server. */
export async function jobOf(file: ChatFile): Promise<StudioJob | null> {
  if (file.base64) return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)))) as StudioJob;
  const res = await fetch("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ action: "studio", id: studioId(file) }) }).catch(() => null);
  return res?.ok ? (((await res.json()) as { job?: StudioJob | null }).job ?? null) : null;
}

/** Draw a scene the model just wrote, for it to look at. */
export async function checkJob(job: StudioJob): Promise<{ ok: boolean; stdout?: string; stderr?: string; files?: { name: string; base64: string }[] }> {
  const data = await packed(job);
  const r = await withStudio((s) => s.ask("check", data));
  if (!r.ok) return { ok: false, stderr: r.error };
  return {
    ok: true,
    stdout: JSON.stringify({ width: r.width, height: r.height, duration: r.duration, problems: r.problems ?? [] }),
    files: r.blob ? [{ name: "frames.jpg", base64: await toBase64(await r.blob.arrayBuffer()) }] : [],
  };
}

/** The person without the background, as a transparent picture. */
export async function cutOut(image: string): Promise<{ ok: boolean; stderr?: string; files?: { name: string; base64: string }[] }> {
  const blob = await (await fetch(image)).blob();
  const r = await withStudio((s) => s.ask("cutout", { blob }));
  if (!r.ok || !r.blob) return { ok: false, stderr: r.error };
  return { ok: true, files: [{ name: "cutout.webp", base64: await toBase64(await r.blob.arrayBuffer()) }] };
}

/** Plain JavaScript from run_code. */
export async function runJs(code: string, files: { name: string; data: ArrayBuffer }[]) {
  const r = await withStudio((s) => s.ask("js", { code, files: Object.fromEntries(files.map((f) => [f.name, new TextDecoder().decode(f.data)])) }));
  if (!r.ok) return { ok: false, stdout: "", stderr: r.error };
  return {
    ok: !r.stderr,
    stdout: r.stdout,
    stderr: r.stderr,
    files: await Promise.all((r.made ?? []).slice(0, 6).map(async (f) => ({ name: f.name, base64: await toBase64(f.data.slice().buffer) }))),
  };
}

/** Length, size and a few frames of an attached file, so Zamil knows what it is. */
export async function lookAtMedia(file: File): Promise<{ info: string; sheet?: string }> {
  const r = await withStudio((s) => s.ask("look", { blob: file, name: file.name }));
  if (!r.ok) throw new Error(r.error);
  const s = r.duration ?? 0;
  const info = r.width ? `video, ${s.toFixed(1)} s, ${r.width}×${r.height}, ${r.sound ? "with" : "no"} sound` : `sound, ${s.toFixed(1)} s`;
  return { info, ...(r.blob ? { sheet: `data:image/jpeg;base64,${await toBase64(await r.blob.arrayBuffer())}` } : {}) };
}
