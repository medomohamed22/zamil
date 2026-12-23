/**
 * The weekly tidy-up: one cheap call reads everything Zamil remembers about the
 * user, joins duplicates, drops what has lost its meaning and writes a short
 * portrait for the user to read. The result is checked here before anything
 * changes: it can't invent ids, lose what the user asked to keep, or empty the memory.
 */
import { aiChat, billed, usageMicros } from "@/lib/ai/chat";
import type { MetaAuth } from "@/lib/meta/client";
import { memoryLine } from "./memoryItem";
import { MEMORY_KINDS, type MemoryItem, type MemoryKind, type ToolContext } from "./types";

export interface TidyPlan {
  merge: { ids: string[]; text: string; kind: MemoryKind }[];
  remove: string[];
  summary: string;
}

const SYSTEM = `You tidy the long-term memory of Zamil, a personal AI assistant. You get every saved memory about one user, with ids and dates.
Do only this:
- merge: join memories that say the same thing or belong in one fact ("User is an accountant" + "User works at an accounting office in Tanta"). Keep every detail and name; add nothing. Never join unrelated facts just to shorten the list.
- remove: memories with no lasting use (one-off requests, things that ended and no longer matter, facts already covered by another memory). When unsure, keep it. Never remove a memory marked KEEP unless its content is fully inside a merge.
- If two memories disagree, the newer one is right: merge into the newer fact.
- summary: 2-4 warm sentences to the user, in the language most memories use, saying what you know about them and how you use it. Speak to them directly ("بتشتغل…"). Only facts from the list. No health, religion or politics.
Most lists need few changes. Write merged facts in the same style as the originals (third person, one sentence).
Reply with JSON only: {"merge":[{"ids":["m_…","m_…"],"text":"…","kind":"profile|preference|style|work|project|other"}],"remove":["m_…"],"summary":"…"}`;

export function parseTidy(raw: string, items: MemoryItem[]): TidyPlan | null {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(/\{[\s\S]*\}/.exec(raw)?.[0] ?? "") as Record<string, unknown>;
  } catch {
    return null;
  }
  const byId = new Map(items.map((m) => [m.id, m]));
  const used = new Set<string>();
  const merge: TidyPlan["merge"] = [];
  for (const g of Array.isArray(d.merge) ? d.merge.slice(0, 15) : []) {
    const r = (g ?? {}) as Record<string, unknown>;
    const ids = [...new Set(Array.isArray(r.ids) ? r.ids : [])].filter((x): x is string => typeof x === "string" && byId.has(x) && !used.has(x));
    const text = typeof r.text === "string" ? r.text.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (ids.length < 2 || text.length < 4) continue;
    ids.forEach((x) => used.add(x));
    merge.push({ ids, text, kind: (MEMORY_KINDS as readonly string[]).includes(r.kind as string) ? (r.kind as MemoryKind) : (byId.get(ids[0])?.kind ?? "other") });
  }
  const remove = (Array.isArray(d.remove) ? d.remove : [])
    // What the user asked to remember is theirs to delete.
    .filter((x): x is string => typeof x === "string" && byId.has(x) && !used.has(x) && byId.get(x)?.source !== "user");
  const left = items.length - remove.length - merge.reduce((n, g) => n + g.ids.length - 1, 0);
  // A result that throws most of it away is a mistake, not a tidy-up.
  if (left < items.length * 0.4) return null;
  return { merge, remove: [...new Set(remove)], summary: typeof d.summary === "string" ? d.summary.trim().slice(0, 700) : "" };
}

export async function tidyMemories(auth: MetaAuth, model: string, items: MemoryItem[], spend?: ToolContext["spend"], signal?: AbortSignal): Promise<TidyPlan | null> {
  const r = await aiChat(auth, {
    model,
    reasoningEffort: "low",
    maxTokens: 1_800,
    signal,
    messages: [
      { role: "system", content: SYSTEM },
      { role: "user", content: `Today: ${new Date().toISOString().slice(0, 10)}\nMemories:\n${items.map((m) => `${memoryLine(m)}${m.source === "user" ? " KEEP" : ""}`).join("\n")}` },
    ],
  });
  spend?.(`memory:${r.model ?? model}`, usageMicros(r.model ?? model, r.usage), 1, billed(r.model ?? model, r.usage));
  return parseTidy(r.content, items);
}
