/**
 * Files on their way to the AI. The phone uploads the original as it is; here it is handed
 * to Claude as a real document (it sees the pages, pictures and tables itself) and its text
 * is kept for later questions, the library and models that can't open files. Files that can be
 * edited stay in our storage for about a day, others are removed right away; Claude's copy
 * expires by itself.
 */
import { assertRealFile } from "@/lib/extract/safe";
import { isBeta } from "@/lib/edition";
import { designNote, isDesignFile } from "@/lib/designFile";
import { randomBytes } from "node:crypto";
import { relevantExcerpt } from "@/lib/client/docSearch";
import { uploadToClaude } from "@/lib/claude/client";
import { claudeReady } from "@/lib/ai/config";
import type { SpendMeter } from "@/lib/ai/spend";
import type { ChatTurn, MessageContentPart } from "@/lib/agent/types";
import { extractFile, kindOf } from "@/lib/extract";
import { piDb } from "./pi";
import { looksScanned, readAllowance, readScannedPdf } from "./readPages";

export const MAX_UPLOAD_BYTES = (isBeta() ? 48 : 40) * 1024 * 1024;
/** Longer PDFs are read as text (the matching parts), so one question can't cost a whole book. */
const SEE_PAGES = 30;
/** Pages of a scan that are copied out as text. */
const SCAN_PAGES = 60;
const TEXT_KEPT = 400_000;
const TEXT_FOR_ONE = 45_000;
/** Claude's copy lives a day longer than our record of it, so a record never points at nothing. */
const CLAUDE_DAYS = 3;

export interface UploadRecord {
  uid: string;
  name: string;
  mime: string;
  size: number;
  state: "waiting" | "opening" | "ready" | "failed";
  at: number;
  pages?: number;
  /** Claude's id for the file: the model can look at it. */
  fileId?: string;
  text?: string;
  info?: string;
  error?: string;
}

const key = (id: string) => `upl:${id}`;

async function record(uid: string, id: string): Promise<UploadRecord | null> {
  const r = (await piDb<{ value?: UploadRecord } | null>("kv_get", { key: key(id) }))?.value;
  return r?.uid === uid ? r : null;
}
const save = (id: string, r: UploadRecord) => piDb("kv_put", { key: key(id), value: r });

async function store<T>(action: "sign" | "read" | "remove" | "sweep", id = ""): Promise<T> {
  const url = process.env.ZAMIL_MEDIA_FUNCTION_URL?.trim().replace(/-media\/?$/, "-upload");
  const res = await fetch(`${url}?action=${action}`, {
    method: "POST",
    headers: { "x-zamil-secret": process.env.ZAMIL_MEDIA_SECRET ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`upload store ${action}: ${res.status}`);
  return (await res.json()) as T;
}

/** Daily: removes what is over a day old even when nobody uploads. */
export const sweepUploads = () => store("sweep").catch(() => undefined);

/** Delete these files now (a deleted account). */
export const removeUploads = (ids: string[]) => Promise.allSettled(ids.slice(0, 200).map((id) => store("remove", id)));

/** A one-time link the client sends the file to. */
export async function startUpload(uid: string, f: { name: string; mime: string; size: number }): Promise<{ id: string; url: string }> {
  const id = `up_${randomBytes(12).toString("hex")}`;
  const { url } = await store<{ url: string }>("sign", id);
  await save(id, { uid, ...f, state: "waiting", at: Date.now() });
  return { id, url };
}

/** A short-lived link to download the user's own upload. */
export async function uploadLink(uid: string, id: string): Promise<string | null> {
  return (await record(uid, id)) ? (await store<{ url: string }>("read", id)).url : null;
}

/** Read an uploaded file. Safe to call twice: the second call waits for the first. */
export async function openUpload(uid: string, id: string, meter: Pick<SpendMeter, "add">): Promise<UploadRecord | null> {
  const r = await record(uid, id);
  if (!r) return null;
  if (r.state === "ready" || r.state === "failed") return r;
  // Opened in the workshop, by its id; there is nothing to read here.
  if (isDesignFile(r.name)) {
    const design: UploadRecord = { ...r, state: "ready", text: designNote(r.name, id), info: "design file" };
    await save(id, design);
    return design;
  }
  if (r.state === "opening" && Date.now() - r.at < 150_000) return settled(uid, id, "ready", 140_000);
  let now: UploadRecord = { ...r, state: "opening", at: Date.now() };
  await save(id, now);
  try {
    const { url } = await store<{ url: string }>("read", id);
    const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`download ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES) throw new Error("size");
    // What the name says must be what is inside, before anything opens it or the model gets it.
    const kind = kindOf(r.name, r.mime);
    if (!kind) throw new Error("kind");
    assertRealFile(bytes, kind);
    if (kind === "pdf") {
      const { PDFDocument } = await import("pdf-lib");
      // Locked or damaged files are refused by the model, so they only go the text way.
      const pages = await PDFDocument.load(bytes, { updateMetadata: false }).then((d) => d.getPageCount(), () => 0);
      if (claudeReady() && pages > 0 && pages <= SEE_PAGES) {
        const fileId = await uploadToClaude(bytes, r.name, "application/pdf", CLAUDE_DAYS).catch((e) => {
          console.error(JSON.stringify({ event: "claude_upload_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
          return undefined;
        });
        now = { ...now, pages, fileId };
        // The question can be answered from here on; the text follows.
        if (fileId) await save(id, now);
      }
    }
    const x = await extractFile(new Uint8Array(bytes), r.name, r.mime).catch(() => ({ text: "", info: undefined }));
    let { text, info } = x as { text: string; info?: string };
    const pages = now.pages || Number(/(\d+) pages?/.exec(info ?? "")?.[1] ?? 0);
    if (kindOf(r.name, r.mime) === "pdf" && pages > 0 && looksScanned(text, pages)) {
      const may = await readAllowance(uid, Math.min(pages, SCAN_PAGES));
      const scan = may.ok ? await readScannedPdf(bytes, may.pages, meter).catch(() => null) : null;
      text = scan?.text ?? "";
      info = scan?.info ?? `PDF, ${pages} pages`;
    }
    text = text.trim();
    now = { ...now, state: text || now.fileId ? "ready" : "failed", text: text.slice(0, TEXT_KEPT), info, ...(pages ? { pages } : {}) };
  } catch (e) {
    console.error(JSON.stringify({ event: "open_upload_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    now = { ...now, state: now.fileId ? "ready" : "failed" };
  }
  await save(id, now);
  // Kept for a day only where Zamil can change the file for the user (see tools/editFiles).
  if (now.state === "failed" || !EDITABLE.has(kindOf(r.name, r.mime) ?? "")) void store("remove", id).catch(() => undefined);
  return now;
}

const EDITABLE = new Set(["pdf", "docx", "xlsx", "pptx"]);

/** The original of an uploaded file while it is still kept; null afterwards. */
export async function originalOf(uid: string, id: string): Promise<{ bytes: Uint8Array; name: string; mime: string } | null> {
  const r = await record(uid, id);
  if (!r) return null;
  const link = await store<{ url: string }>("read", id).catch(() => null);
  const res = link && (await fetch(link.url, { signal: AbortSignal.timeout(60_000) }).catch(() => null));
  return res?.ok ? { bytes: new Uint8Array(await res.arrayBuffer()), name: r.name, mime: r.mime } : null;
}

/** Keep a file Zamil just edited, so the next change starts from it. */
export async function keepUpload(uid: string, bytes: Uint8Array, name: string, mime: string): Promise<string> {
  const { id, url } = await startUpload(uid, { name, mime, size: bytes.length });
  const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`keep ${res.status}`);
  return id;
}

/** Wait until the model can look at the file ("seen") or all of it is read ("ready"). */
async function settled(uid: string, id: string, until: "seen" | "ready", ms: number): Promise<UploadRecord | null> {
  const end = Date.now() + ms;
  for (;;) {
    const r = await record(uid, id);
    if (!r || r.state === "ready" || r.state === "failed" || (until === "seen" && r.fileId)) return r;
    if (Date.now() > end) return r;
    await new Promise((ok) => setTimeout(ok, 700));
  }
}

const docBlock = (id: string) => new RegExp(`\\n*<document [^>]*file="${id}"[^>]*>[\\s\\S]*?</document>`, "g");

/**
 * Put uploaded files into the conversation: as the file itself while it is being discussed
 * (`see`), otherwise as its text.
 */
export async function attachUploads(turns: ChatTurn[], o: { uid: string; see: boolean; question: string; meter: Pick<SpendMeter, "add">; maxText?: number }): Promise<ChatTurn[]> {
  return Promise.all(
    turns.map(async (t): Promise<ChatTurn> => {
      if (t.role !== "user" || typeof t.content === "string" || !t.content.some((p) => p.type === "upload")) return t;
      let parts: MessageContentPart[] = t.content.filter((p) => p.type !== "upload");
      const files: MessageContentPart[] = [];
      const names: string[] = [];
      for (const p of t.content) {
        if (p.type !== "upload") continue;
        const hasText = parts.some((x) => x.type === "text" && x.text.includes(`file="${p.id}"`));
        if (hasText && !o.see) continue;
        let r = await record(o.uid, p.id).catch(() => null);
        // Sent before the reading began (or its request got lost): read it now.
        if (r?.state === "waiting") r = await openUpload(o.uid, p.id, o.meter).catch(() => null);
        else if (r?.state === "opening") r = await settled(o.uid, p.id, o.see ? "seen" : "ready", 100_000).catch(() => null);
        if (o.see && r?.fileId) {
          const own = parts.flatMap((x) => (x.type === "text" ? (x.text.match(docBlock(p.id)) ?? []) : [])).join("");
          parts = parts.map((x) => (x.type === "text" ? { ...x, text: x.text.replace(docBlock(p.id), "").trim() || p.name } : x));
          names.push(`[file id of "${p.name}": ${p.id}]`);
          files.push({ type: "document", file_id: r.fileId, name: p.name, text: own || (r.text ? wrap(p.name, r, o.question, TEXT_FOR_ONE) : "") });
        } else if (!hasText) {
          files.push({ type: "text", text: r?.text ? wrap(p.name, r, o.question, o.maxText ?? TEXT_FOR_ONE, p.id) : `[Attached file: ${p.name} — it could not be opened. Tell the user, and suggest sending it as PDF or as photos.]` });
        }
      }
      return { ...t, content: [...files, ...(names.length ? [{ type: "text" as const, text: names.join("\n") }] : []), ...parts] };
    }),
  );
}

const wrap = (name: string, r: UploadRecord, question: string, max: number, id?: string) =>
  `<document name="${name.replace(/"/g, "'")}"${id ? ` file="${id}"` : ""}${r.info ? ` info="${r.info}"` : ""}>\n${relevantExcerpt(r.text ?? "", question, max).text}\n</document>`;
