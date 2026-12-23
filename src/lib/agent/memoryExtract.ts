/**
 * Automatic memory: after a reply, a small cheap call reads the latest
 * exchange and the current memories, and returns what to add, update or
 * remove — lasting facts about the user (and, in a project chat, about the
 * project). The client applies the changes to its memory list.
 */

import type { MetaAuth } from "@/lib/meta/client";
import { aiChat, usageMicros } from "@/lib/ai/chat";
import { memoryLine, untilOf } from "./memoryItem";
import { MEMORY_KINDS, type MemoryItem, type MemoryKind } from "./types";

export interface MemoryOps {
  add: { text: string; kind: MemoryKind; scope: "user" | "project"; until?: number }[];
  /** changed: it was true before (kept as history). corrected: it was wrong. */
  update: { id: string; text: string; kind?: MemoryKind; until?: number; how?: "changed" | "corrected" }[];
  remove: string[];
}

export const EMPTY_OPS: MemoryOps = { add: [], update: [], remove: [] };

/**
 * Cheap pre-check: is there any sign of a lasting personal fact or
 * preference in the user's message? (Skips the model call for most messages.)
 */
export function worthChecking(userText: string): boolean {
  const t = userText.toLowerCase();
  if (t.length < 8) return false;
  return /\b(i am|i'm|im a|my name|call me|i work|i live|i'm from|i prefer|i like|i love|i hate|i don't like|always|never|from now on|remember|moved to|got (married|a job|promoted)|new job|my (exam|trip|wedding|flight)|my (job|company|business|team|kids?|wife|husband|son|daughter|style|project|goal)|please (use|write|answer|reply))\b|اسمي|انا اسمي|أنا اسمي|ناديني|انا |أنا |بشتغل|اشتغل|أعمل|اعمل في|شغلي|شغلتي|وظيفتي|مهنتي|ساكن|اسكن|أسكن|عايش|من مصر|من السعودية|بحب|احب|أحب|بفضل|أفضل|افضل|مبحبش|ما بحب|لا أحب|دايما|دائما|دائماً|متكتبش|ماتكتبش|اكتبلي|ردّ علي|رد عليا|ابني|بنتي|مراتي|جوزي|شركتي|مشروعي|بيزنس|عميلي|عملائي|افتكر|تذكر|نقلت|سبت الشغل|اترقيت|اتجوزت|خطبت|خلفت|امتحان|مسافر|هسافر|سفري|فرحي|خليك فاكر|من هنا ورايح|بعد كده/u.test(
    t,
  );
}

const SYSTEM = `You maintain the long-term memory of an AI assistant called Zamil. Read the latest exchange and the current memories, then decide what to change.
Save ONLY lasting facts that will help in future chats:
- profile: name, job/field, company, city/country, language or dialect, family facts the user volunteered.
- preference: what they like or dislike, tools they use, recurring needs.
- style: how they want answers (short/long, tone, format, language, emojis or not).
- work: their ongoing work, business, audience, products, goals.
- project (only when a project is given): the project's goal, audience, decisions, names, terms, constraints.
Never save: passwords, keys, card or ID numbers, exact addresses, health, religion, politics or sexual details, one-off requests ("make a poster", "translate this"), or anything the assistant said about itself.
- dated: an event that matters for a while (exam, trip, launch, deadline) when the user gave its time: save it with "until" = its date.
When life moved on (new city, job, plan, status), UPDATE the old memory with "how":"changed" so its history is kept; when it was simply wrong, use "how":"corrected".
Prefer updating an existing memory over adding a near-duplicate. Remove a memory only if the user contradicts it or asks to forget it.
Write each memory as one short sentence in the user's language, in the third person ("User is…" / "المستخدم…"). Most exchanges need NO change.
Reply with JSON only: {"add":[{"text":"…","kind":"profile|preference|style|work|project|other","scope":"user|project","until":"YYYY-MM-DD (only for dated)"}],"update":[{"id":"m_…","text":"…","how":"changed|corrected"}],"remove":["m_…"]}`;

function clip(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

/** Parse and validate the model's JSON (anything off is dropped). */
export function parseOps(raw: string, existing: MemoryItem[], hasProject: boolean): MemoryOps {
  const m = /\{[\s\S]*\}/.exec(raw);
  if (!m) return EMPTY_OPS;
  let data: unknown;
  try {
    data = JSON.parse(m[0]);
  } catch {
    return EMPTY_OPS;
  }
  const d = (data ?? {}) as Record<string, unknown>;
  const ids = new Set(existing.map((x) => x.id));
  const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 300) : "");
  const kindOf = (v: unknown): MemoryKind => ((MEMORY_KINDS as readonly string[]).includes(v as string) ? (v as MemoryKind) : "other");
  const unsafe = (t: string) => /(?:\d[ -]?){12,18}\d|password|passphrase|كلمة (السر|المرور)|باسورد/i.test(t);
  const known = new Set(existing.map((x) => x.text.toLowerCase()));
  const add = (Array.isArray(d.add) ? d.add : [])
    .slice(0, 3)
    .map((a) => {
      const r = (a ?? {}) as Record<string, unknown>;
      const scope: "user" | "project" = r.scope === "project" && hasProject ? "project" : "user";
      const until = untilOf(r.until);
      return { text: text(r.text), kind: kindOf(r.kind), scope, ...(until ? { until } : {}) };
    })
    .filter((a) => a.text.length >= 4 && !unsafe(a.text) && !known.has(a.text.toLowerCase()));
  const update = (Array.isArray(d.update) ? d.update : [])
    .slice(0, 3)
    .map((u) => {
      const r = (u ?? {}) as Record<string, unknown>;
      const until = untilOf(r.until);
      const how = r.how === "corrected" ? ("corrected" as const) : ("changed" as const);
      return { id: typeof r.id === "string" ? r.id : "", text: text(r.text), ...(r.kind ? { kind: kindOf(r.kind) } : {}), ...(until ? { until } : {}), how };
    })
    .filter((u) => ids.has(u.id) && u.text.length >= 4 && !unsafe(u.text));
  const remove = (Array.isArray(d.remove) ? d.remove : []).filter((id): id is string => typeof id === "string" && ids.has(id)).slice(0, 3);
  return { add, update, remove };
}

export async function extractMemoryOps(
  auth: MetaAuth,
  model: string,
  input: { user: string; assistant: string; memories: MemoryItem[]; project?: { name: string } | null },
  signal?: AbortSignal,
  spend?: (kind: string, micros: number) => void,
): Promise<MemoryOps> {
  const list = input.memories.length
    ? input.memories.map((m) => `${memoryLine(m)}${m.projectId ? " (project)" : ""}`).join("\n")
    : "(none)";
  const r = await aiChat(auth, {
    model,
    reasoningEffort: "minimal",
    maxTokens: 300,
    promptCacheKey: "zamil-memory-v1",
    signal,
    messages: [
      { role: "system", content: SYSTEM },
      {
        role: "user",
        content: `Today: ${new Date().toISOString().slice(0, 10)}\n${input.project ? `Project: ${input.project.name}\n` : "No project.\n"}Current memories:\n${list}\n\nLatest exchange:\nUser: ${clip(input.user, 2000)}\nAssistant: ${clip(input.assistant, 800)}`,
      },
    ],
  });
  spend?.(`memory:${model}`, usageMicros(r.model ?? model, r.usage));
  return parseOps(r.content, input.memories, Boolean(input.project));
}
