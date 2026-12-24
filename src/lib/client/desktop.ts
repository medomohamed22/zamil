"use client";

/**
 * The computer side of Zamil for Windows (desktop/): present only inside that app. The app
 * itself decides what is allowed and asks the person; this file only carries the work.
 */
import { attachUploadLink } from "./readFile";
import { runPython, toBase64 } from "./python";

export interface DesktopFolder {
  name: string;
  path: string;
}
type Answer = { ok: boolean; error?: string; text?: string; name?: string; data?: Uint8Array; token?: string };
interface Bridge {
  version: number;
  folders(): Promise<{ folders: DesktopFolder[] }>;
  choose(): Promise<{ folders: DesktopFolder[]; error?: string }>;
  close(path: string): Promise<{ folders: DesktopFolder[] }>;
  show(path: string): Promise<void>;
  lang(l: string): Promise<void>;
  tool(name: string, args: Record<string, unknown>): Promise<Answer>;
}
export const desktop = (): Bridge | null => (typeof window === "undefined" ? null : ((window as { zamilDesktop?: Bridge }).zamilDesktop ?? null));

/** Names of the open folders, for the next message. */
let open: string[] = [];
export const setOpenFolders = (f: DesktopFolder[]) => {
  open = f.map((x) => x.name);
};
export const openFolders = () => open;

type Result = { ok: boolean; stdout?: string; stderr?: string; files?: { name: string; base64: string }[] };
const bad = (stderr?: string): Result => ({ ok: false, stderr });
const DIRECT = new Set(["list", "find", "read", "edit", "move", "remove", "undo"]);

async function bytes(path: string): Promise<{ name: string; data: Uint8Array<ArrayBuffer> }> {
  const r = await desktop()?.tool("bytes", { path });
  if (!r?.ok || !r.data) throw new Error(r?.error ?? "The file can't be read.");
  return { name: r.name ?? path, data: new Uint8Array(r.data) };
}
/** A file of an open folder, for Zamil Studio. */
export async function folderFile(path: string): Promise<Blob | null> {
  return desktop() ? bytes(path).then((f) => new Blob([f.data]), () => null) : null;
}

/** Work asked for by the server's computer tools. */
export async function runDesktop(tool: string, a: Record<string, unknown>): Promise<Result> {
  const d = desktop();
  if (!d) return bad("This works only in Zamil for Windows.");
  const say = (r: Answer): Result => (r.ok ? { ok: true, stdout: r.text } : bad(r.error));
  try {
    if (DIRECT.has(tool)) return say(await d.tool(tool, a));
    if (tool === "write") {
      // A file edited on the server arrives by link.
      const files = await Promise.all(
        (a.files as { path: string; text?: string; url?: string }[]).map(async (f) => (f.url ? { path: f.path, data: new Uint8Array(await (await fetch(f.url)).arrayBuffer()) } : { path: f.path, text: f.text ?? "" })),
      );
      return say(await d.tool("write", { files }));
    }
    if (tool === "open") {
      const f = await bytes(String(a.path));
      if (/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name)) {
        const c = await scaled(new Blob([f.data]), 1024);
        return { ok: true, stdout: `Picture ${f.name}`, files: [{ name: "look.jpg", base64: await toBase64(await (await c.convertToBlob({ type: "image/jpeg", quality: 0.82 })).arrayBuffer()) }] };
      }
      return { ok: true, stdout: await attachUploadLink(new File([f.data], f.name)) };
    }
    if (tool === "python") {
      const list = await Promise.all(((a.files as string[]) ?? []).slice(0, 20).map(bytes));
      const r = await runPython(String(a.code), list.map((f) => ({ name: f.name, data: f.data.buffer })));
      const out = `${r.stdout ?? ""}${r.stderr ? `\nstderr:\n${r.stderr}` : ""}`;
      if (!r.ok || !r.files?.length) return { ok: Boolean(r.ok), stdout: out, stderr: r.ok ? undefined : out };
      const folder = String(a.save_to ?? "").replace(/[\\/]+$/, "");
      const saved = await d.tool("write", { files: r.files.map((f) => ({ path: folder ? `${folder}/${f.name}` : f.name, data: new Uint8Array(f.data) })) });
      return saved.ok ? { ok: true, stdout: `${out}\n${saved.text}` } : bad(`${out}\nThe files were not saved: ${saved.error}`);
    }
    if (tool === "pictures") return await pictures(d, a);
    return bad("unknown tool");
  } catch (e) {
    return bad(e instanceof Error ? e.message : "It didn't work.");
  }
}

async function scaled(blob: Blob, edge: number): Promise<OffscreenCanvas> {
  const img = await createImageBitmap(blob);
  const s = Math.min(1, edge / Math.max(img.width, img.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(img.width * s)), Math.max(1, Math.round(img.height * s)));
  c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return c;
}

/** The same change on many pictures: asked once, done one by one, the originals stay. */
async function pictures(d: Bridge, a: Record<string, unknown>): Promise<Result> {
  const paths = a.paths as string[];
  const ext = a.format === "png" ? "png" : a.format === "webp" ? "webp" : "jpg";
  const type = ext === "jpg" ? "image/jpeg" : `image/${ext}`;
  const folder = String(a.save_to).replace(/[\\/]+$/, "");
  const target = (p: string) => `${folder}/${(p.split(/[\\/]/).pop() ?? p).replace(/\.[^.]+$/, "")}.${ext}`;
  const names = paths.map(target);
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) return bad("Two pictures would get the same name. Save them to different folders.");
  const plan = await d.tool("plan", { paths: names });
  if (!plan.ok) return bad(plan.error);
  const failed: string[] = [];
  let before = 0, after = 0;
  for (const [i, p] of paths.entries()) {
    try {
      const f = await bytes(p);
      const c = await scaled(new Blob([f.data]), Number(a.max_edge) || 100_000);
      const text = String(a.watermark ?? "").trim();
      const x = c.getContext("2d");
      if (text && x) {
        const size = Math.max(14, Math.min(c.width, c.height) * 0.045);
        x.font = `700 ${size}px sans-serif`;
        x.textAlign = "right";
        x.textBaseline = "bottom";
        x.lineWidth = size * 0.12;
        x.strokeStyle = "rgba(0,0,0,.55)";
        x.fillStyle = "rgba(255,255,255,.88)";
        x.strokeText(text, c.width - size * 0.7, c.height - size * 0.6);
        x.fillText(text, c.width - size * 0.7, c.height - size * 0.6);
      }
      const out = await c.convertToBlob({ type, quality: Math.min(1, Math.max(0.2, Number(a.quality ?? 85) / 100)) });
      const r = await d.tool("write", { token: plan.token, files: [{ path: names[i], data: new Uint8Array(await out.arrayBuffer()) }] });
      if (!r.ok) throw new Error(r.error);
      before += f.data.length;
      after += out.size;
    } catch (e) {
      failed.push(`${p}: ${e instanceof Error ? e.message : "failed"}`);
    }
  }
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
  return { ok: failed.length < paths.length, stdout: `Saved ${paths.length - failed.length} of ${paths.length} in ${folder} (${mb(before)} → ${mb(after)}).${failed.length ? `\nFailed:\n${failed.slice(0, 20).join("\n")}` : ""}`, ...(failed.length === paths.length ? { stderr: failed.slice(0, 5).join("\n") } : {}) };
}
