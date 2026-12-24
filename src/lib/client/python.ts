"use client";

/**
 * Python on the user's device (see public/py/runner.js): one hidden sandboxed
 * frame, created on first use and kept for the next runs.
 */
import { getBlobs } from "./blobStore";
import type { ClientToolEvent } from "@/lib/agent/types";
import { piAuthHeader } from "./pi";

const VERSION = "0.27.7";

interface RunResult {
  ok?: boolean;
  unavailable?: boolean;
  stdout?: string;
  stderr?: string;
  files?: { name: string; data: ArrayBuffer }[];
}

let frame: Promise<HTMLIFrameElement> | null = null;

function runner(): Promise<HTMLIFrameElement> {
  frame ??= new Promise((resolve, reject) => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.src = "/py/runner.html";
    f.title = "Python";
    f.style.display = "none";
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onReady);
      f.remove();
      frame = null;
      reject(new Error("runner did not start"));
    }, 20_000);
    const onReady = (e: MessageEvent) => {
      if (e.source !== f.contentWindow || (e.data as { type?: string })?.type !== "ready") return;
      window.clearTimeout(timer);
      window.removeEventListener("message", onReady);
      resolve(f);
    };
    window.addEventListener("message", onReady);
    document.body.appendChild(f);
  });
  return frame;
}

export const canRunPython = () => typeof WebAssembly === "object" && typeof Worker === "function";

export async function runPython(code: string, files: { name: string; data: ArrayBuffer }[]): Promise<RunResult> {
  const f = await runner();
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as RunResult & { type?: string; id?: string };
      if (e.source !== f.contentWindow || d?.type !== "result" || d.id !== id) return;
      window.removeEventListener("message", onMessage);
      resolve(d);
    };
    window.addEventListener("message", onMessage);
    f.contentWindow?.postMessage({ type: "run", id, code, files, version: VERSION }, "*");
  });
}

export const toBase64 = (data: ArrayBuffer) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(new Blob([data]));
  });

/** Key of an attached data file's original bytes on this device. */
export const rawKey = (attachmentId: string) => `raw:${attachmentId}`;
/** Files worth keeping whole for Python. */
export const isDataFile = (name: string) => /\.(xlsx|csv|tsv|json|txt)$/i.test(name);

export interface ToolOutcome {
  ok?: boolean;
  unavailable?: boolean;
  stdout?: string;
  stderr?: string;
  files?: { name: string; base64: string }[];
}
/** Run what the server asked this device for. */
export async function clientToolResult({ code, kind, job, image, tool, args }: Omit<ClientToolEvent, "type">, attachments: { id: string; name: string }[]): Promise<ToolOutcome> {
  try {
    if (kind === "desktop" && tool) return await (await import("./desktop")).runDesktop(tool, args ?? {});
    if (kind === "cutout" && image) return await (await import("./studio")).cutOut(image);
    if (kind === "studio" && job) return await (await import("./studio")).checkJob(job);
    const wanted = attachments.filter((a) => isDataFile(a.name)).slice(-6);
    const blobs = await getBlobs(wanted.map((a) => rawKey(a.id)));
    const files: { name: string; data: ArrayBuffer }[] = [];
    for (const a of wanted) {
      const b = blobs.get(rawKey(a.id));
      if (b instanceof Blob) files.push({ name: a.name, data: await b.arrayBuffer() });
    }
    if (kind === "js") return await (await import("./studio")).runJs(code, files);
    const r = await runPython(code, files);
    return { ...r, files: await Promise.all((r.files ?? []).map(async (f) => ({ name: f.name, base64: await toBase64(f.data) }))) };
  } catch (e) {
    return { unavailable: true, stderr: e instanceof Error ? e.message : "failed" };
  }
}
/** …and send the outcome back. */
export async function answerClientTool(event: Omit<ClientToolEvent, "type">, attachments: { id: string; name: string }[]): Promise<void> {
  await send(event.id, await clientToolResult(event, attachments));
}

async function send(id: string, result: ToolOutcome): Promise<void> {
  const post = (body: object) =>
    fetch("/api/ai/client-result", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify({ id, result: body }) });
  const res = await post(result).catch(() => null);
  // Too big or a network hiccup: at least say what happened.
  if (!res?.ok) await post({ ok: result.ok, stdout: result.stdout, stderr: `${result.stderr ?? ""}\nThe files could not be sent back (too large).` }).catch(() => null);
}
