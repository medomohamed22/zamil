/**
 * Validate and normalize the chat request body (untrusted client input).
 */

import { isBeta } from "@/lib/edition";
import { wrongLayout } from "./layout";
import { meansAi } from "./words";
import { isStoredMediaUrl } from "@/lib/server/media";
import { isUploadId } from "@/lib/uploadId";
import { MEMORY_KINDS, type ChatTurn, type MemoryItem, type MemoryKind, type MessageContent, type MessageContentPart } from "./types";

/** ~6 MB of image bytes per photo (base64 is 4/3 of the bytes). */
export const MAX_IMAGE_DATA_URL_CHARS = 8_000_000;
export const MAX_IMAGES_PER_MESSAGE = 5;
export const MAX_TEXT_CHARS = 100_000;
export const MAX_MESSAGES = isBeta() ? 300 : 60;

const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|webp|gif);base64,/;

export function normalizeContent(raw: unknown): MessageContent | null {
  if (typeof raw === "string") {
    const t = raw.trim().slice(0, MAX_TEXT_CHARS);
    return t === "" ? null : t;
  }
  if (!Array.isArray(raw)) return null;
  const parts: MessageContentPart[] = [];
  let images = 0;
  let files = 0;
  for (const p of raw) {
    if (typeof p !== "object" || p === null) continue;
    const part = p as { type?: unknown; text?: unknown; image_url?: unknown; id?: unknown; name?: unknown };
    if (part.type === "text" && typeof part.text === "string" && part.text.trim() !== "") {
      parts.push({ type: "text", text: part.text.trim().slice(0, MAX_TEXT_CHARS) });
    } else if (part.type === "upload" && isUploadId(part.id) && files < 5) {
      parts.push({ type: "upload", id: part.id, name: typeof part.name === "string" ? part.name.slice(0, 160) : "file" });
      files += 1;
    } else if (part.type === "image_url" && images < MAX_IMAGES_PER_MESSAGE && part.image_url && typeof part.image_url === "object") {
      const url = (part.image_url as { url?: unknown }).url;
      if (typeof url === "string" && IMAGE_DATA_URL.test(url) && url.length <= MAX_IMAGE_DATA_URL_CHARS) {
        const { ref, original } = part as { ref?: unknown; original?: unknown };
        parts.push({
          type: "image_url",
          image_url: { url },
          ...(typeof ref === "string" && /^[a-z0-9-]{4,40}$/.test(ref) ? { ref } : {}),
          ...(isUploadId(original) ? { original } : {}),
        });
        images += 1;
      }
    }
  }
  return parts.length > 0 ? parts : null;
}

export function normalizeTurns(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-MAX_MESSAGES)
    .map((m): ChatTurn | null => {
      if (typeof m !== "object" || m === null) return null;
      const msg = m as { role?: unknown; content?: unknown; id?: unknown };
      const content = normalizeContent(msg.content);
      if (!content) return null;
      const id = typeof msg.id === "string" && /^[\w-]{1,64}$/.test(msg.id) ? { id: msg.id } : {};
      // Assistant turns are text only.
      if (msg.role === "assistant") {
        return typeof content === "string" ? { role: "assistant", content, ...id } : null;
      }
      return { role: "user", content, ...id };
    })
    .filter((m): m is ChatTurn => m !== null);
}

export function contentText(content: MessageContent): string {
  if (typeof content === "string") return content;
  return content
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("\n");
}

export function nonEmptyString(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
}

export const MAX_IMAGE_REFS = isBeta() ? 24 : 4;
const IMAGE_ID = /^img_[a-z0-9]{6,24}$/;

/** Generated images the client sends back so the agent can edit them. */
/** Files made earlier in this chat: only copies in our own storage. */
export function parseFileRefs(raw: unknown): Map<string, string> {
  const refs = new Map<string, string>();
  for (const r of Array.isArray(raw) ? raw.slice(isBeta() ? -40 : -12) : []) {
    const { id, url } = (r ?? {}) as { id?: unknown; url?: unknown };
    if (typeof id === "string" && /^file_[a-z0-9]{6,40}$/.test(id) && typeof url === "string" && url.length < 2000 && isStoredMediaUrl(url)) refs.set(id, url);
  }
  return refs;
}

export function parseImageRefs(raw: unknown): Map<string, string> {
  const refs = new Map<string, string>();
  if (!Array.isArray(raw)) return refs;
  for (const r of raw.slice(-MAX_IMAGE_REFS)) {
    if (typeof r !== "object" || r === null) continue;
    const { id, url } = r as { id?: unknown; url?: unknown };
    if (
      typeof id === "string" &&
      IMAGE_ID.test(id) &&
      typeof url === "string" &&
      ((IMAGE_DATA_URL.test(url) && url.length <= MAX_IMAGE_DATA_URL_CHARS) || (url.length < 2000 && isStoredMediaUrl(url)))
    ) {
      refs.set(id, url);
    }
  }
  return refs;
}

/**
 * Give every image the user attached an id, label it in the text the model
 * sees, and add it to the refs so edit_image can use it. The id comes from
 * the client's stable attachment id (upload_<ref>), so it never changes
 * between turns; images without one get a positional id. The `ref` field
 * is removed here, before anything is sent to Meta.
 */
export function labelUploads(turns: ChatTurn[], refs: Map<string, string>, originals?: Map<string, string>): ChatTurn[] {
  let n = 0;
  return turns.map((t) => {
    if (t.role !== "user" || typeof t.content === "string") return t;
    const parts: MessageContentPart[] = [];
    for (const p of t.content) {
      if (p.type === "image_url") {
        n += 1;
        const id = p.ref ? `upload_${p.ref}` : `upload_${n}`;
        refs.set(id, p.image_url.url);
        if (p.original) originals?.set(id, p.original);
        parts.push({ type: "text", text: `[attached image id: ${id}]` });
        parts.push({ type: "image_url", image_url: { url: p.image_url.url } });
        continue;
      }
      parts.push(p);
    }
    return { role: "user", content: parts };
  });
}

const MEMORY_ID = /^m_[a-z0-9]{4,20}$/;

/** The user's saved memories, sent by the client (untrusted, size-capped). */
const PROJECT_ID = /^[\w-]{1,64}$/;

export function parseMemories(raw: unknown): MemoryItem[] {
  if (!Array.isArray(raw)) return [];
  const out: MemoryItem[] = [];
  for (const m of raw.slice(0, 90)) {
    if (typeof m !== "object" || m === null) continue;
    const { id, text, kind, projectId, source, was, ...r } = m as { id?: unknown; text?: unknown; kind?: unknown; projectId?: unknown; source?: unknown; was?: unknown } & Record<string, unknown>;
    const ms = (v: unknown) => (typeof v === "number" && v > 0 && v < 8e12 ? v : undefined);
    const history = (Array.isArray(was) ? was : []).slice(0, 3).flatMap((w) => {
      const x = (w ?? {}) as { text?: unknown; until?: unknown; from?: unknown };
      const until = ms(x.until);
      const from = ms(x.from);
      return typeof x.text === "string" && until ? [{ text: x.text.replace(/\s+/g, " ").trim().slice(0, 300), until, ...(from ? { from } : {}) }] : [];
    });
    if (typeof id === "string" && MEMORY_ID.test(id) && typeof text === "string" && text.trim()) {
      out.push({
        id,
        text: text.replace(/\s+/g, " ").trim().slice(0, 300),
        ...(typeof kind === "string" && (MEMORY_KINDS as readonly string[]).includes(kind) ? { kind: kind as MemoryKind } : {}),
        ...(typeof projectId === "string" && PROJECT_ID.test(projectId) ? { projectId } : {}),
        ...(source === "user" || source === "auto" ? { source } : {}),
        ...(ms(r.updatedAt) ? { updatedAt: ms(r.updatedAt) } : {}),
        ...(ms(r.at) ? { at: ms(r.at) } : {}),
        ...(ms(r.until) ? { until: ms(r.until) } : {}),
        ...(history.length ? { was: history } : {}),
      });
    }
  }
  return out;
}

/** Running summary of older messages, kept by the client. */
export function parseSummary(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  return t ? t.slice(0, isBeta() ? 16_000 : 4_000) : null;
}

/** Tool hints the "+" menu can attach to a message. */
export const TOOL_HINTS = ["image", "search", "file", "study", "video", "code", "deep", "research"] as const;
export type ToolHint = (typeof TOOL_HINTS)[number];

export function parseToolHint(raw: unknown): ToolHint | undefined {
  return typeof raw === "string" && (TOOL_HINTS as readonly string[]).includes(raw) ? (raw as ToolHint) : undefined;
}

/** Tool groups to preload for a hint (core tools need no group). */
export function hintGroups(hint: ToolHint | undefined): string[] {
  switch (hint) {
    case "image":
      return ["image_editing"];
    case "file":
      return ["files"];
    case "video":
      return []; // video generation is off for now
    case "code":
      return ["code"];
    case "research":
      return ["research"];
    default:
      return [];
  }
}

const HINT_LINES: Record<ToolHint, string> = {
  image: "The user picked: create an image. Use generate_image (then the image tools for any text).",
  search: "The user picked: search the web. Call web_search once, then answer with sources.",
  file: "The user picked: make a file. Create the requested file with the files tools.",
  study: "The user picked: study mode. Load the study-tutor skill. Teach step by step: explain simply, give one example, then ask one short question to check understanding. Do not just give final answers to homework.",
  video: "The user asked for a video. Video generation is coming soon to Zamil and isn't available yet: say so briefly and offer an image instead.",
  deep: "The user picked: deep answer. Think it through with extra care.",
  research: "The user picked: deep research. Call deep_research with 2-3 independent angles.",
  code: "The user picked: run code. Use run_code if it is available, otherwise calculate.",
};

/** Append the hint as a short note to the last user turn (keeps the cached prefix intact). */
export function applyToolHint(turns: ChatTurn[], hint: ToolHint | undefined): ChatTurn[] {
  if (!hint || turns.length === 0) return turns;
  const last = turns[turns.length - 1];
  if (last.role !== "user") return turns;
  const note = `\n\n[${HINT_LINES[hint]}]`;
  const content: MessageContent =
    typeof last.content === "string"
      ? last.content + note
      : [...last.content, { type: "text", text: note.trim() }];
  return [...turns.slice(0, -1), { ...last, content }];
}

/** "Adjust the reply" buttons: redo the last answer in a different way. */
export type Rewrite = "shorter" | "longer" | "smarter" | "simpler";
const REWRITE_LINES: Record<Rewrite, string> = {
  shorter: "Rewrite your previous answer to this message much shorter: keep only the essentials.",
  longer: "Rewrite your previous answer to this message in more depth: more detail, examples and steps.",
  smarter: "Answer again more carefully: think it through, check facts and edge cases, and give a more accurate, expert answer.",
  simpler: "Answer again in simpler words, as if explaining to a beginner, with a short example.",
};

export function parseRewrite(raw: unknown): Rewrite | undefined {
  return typeof raw === "string" && raw in REWRITE_LINES ? (raw as Rewrite) : undefined;
}

/** Arabic typed with the English keyboard on: the model is told what it says. */
export function noteLayout(turns: ChatTurn[]): ChatTurn[] {
  const last = turns.at(-1);
  if (last?.role !== "user") return turns;
  const text = typeof last.content === "string" ? last.content : last.content.map((p) => (p.type === "text" ? p.text : "")).join(" ");
  const meant = wrongLayout(text);
  const ai = isBeta() && meansAi(text);
  if (!meant && !ai) return turns;
  const note = ai ? "\n\n[\"Ai\" here means: made with artificial intelligence (generate the picture). It is not the .ai file format.]" : `\n\n[Part of this was typed with the wrong keyboard layout. In Arabic it reads: "${meant}". Take that as what the user said, exactly (بس = only); don't mention it unless it stays unclear.]`;
  return [...turns.slice(0, -1), { ...last, content: typeof last.content === "string" ? last.content + note : [...last.content, { type: "text", text: note.trim() }] }];
}

/** Append the rewrite instruction (and the previous answer, so "shorter" has something to shorten). */
export function applyRewrite(turns: ChatTurn[], rewrite: Rewrite | undefined, previous?: string): ChatTurn[] {
  if (!rewrite || turns.length === 0) return turns;
  const last = turns[turns.length - 1];
  if (last.role !== "user") return turns;
  const prev = previous?.trim() ? `\n\nYour previous answer:\n"""\n${previous.trim().slice(0, 6000)}\n"""` : "";
  const note = `\n\n[${REWRITE_LINES[rewrite]}${prev}]`;
  const content: MessageContent =
    typeof last.content === "string" ? last.content + note : [...last.content, { type: "text", text: note.trim() }];
  return [...turns.slice(0, -1), { ...last, content }];
}

/** A project: shared instructions and reference files for every chat in it. */
export interface ProjectContext {
  id?: string;
  name: string;
  instructions: string;
  files: { name: string; text: string }[];
}

export const MAX_PROJECT_CHARS = 60_000;

export function parseProject(raw: unknown): ProjectContext | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 80) : "";
  const instructions = typeof r.instructions === "string" ? r.instructions.trim().slice(0, 8000) : "";
  let budget = MAX_PROJECT_CHARS - instructions.length;
  const files: { name: string; text: string }[] = [];
  if (Array.isArray(r.files)) {
    for (const f of r.files.slice(0, 20)) {
      if (!f || typeof f !== "object") continue;
      const fr = f as Record<string, unknown>;
      if (typeof fr.name !== "string" || typeof fr.text !== "string" || budget <= 0) continue;
      const text = fr.text.slice(0, budget);
      budget -= text.length;
      files.push({ name: fr.name.slice(0, 120), text });
    }
  }
  if (!name && !instructions && files.length === 0) return null;
  const id = typeof r.id === "string" && PROJECT_ID.test(r.id) ? r.id : undefined;
  return { ...(id ? { id } : {}), name, instructions, files };
}

/** Project context as the first turns of the chat (stable → cached with the prefix). */
export function projectTurns(p: ProjectContext | null): ChatTurn[] {
  if (!p) return [];
  const parts = [`[Project: ${p.name || "untitled"}] Follow these project instructions in every answer of this chat.`];
  if (p.instructions) parts.push(`Instructions:\n${p.instructions}`);
  for (const f of p.files) parts.push(`<document name="${f.name.replace(/"/g, "'")}">\n${f.text}\n</document>`);
  return [
    { role: "user", content: parts.join("\n\n") },
    { role: "assistant", content: "Understood — I'll follow the project instructions and use its files." },
  ];
}
