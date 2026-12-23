/**
 * Learning from finished work. When a job went well and has a method worth
 * repeating, Zamil offers to save it as the user's own skill; when the user
 * corrects a skill's result, it offers to improve the skill. Nothing is saved
 * until the user reads and approves it.
 */
import { aiChat, billed, usageMicros } from "@/lib/ai/chat";
import type { MetaAuth } from "@/lib/meta/client";
import type { ToolContext } from "./types";

/** Steps that say nothing about a method. */
const NOT_WORK = new Set(["think", "todo_write", "load_tools", "load_skill", "memory_save", "memory_forget", "save_skill", "search_chats", "datetime", "calculate", "schedule_create", "schedule_list", "schedule_delete", "start_background_task", "view_image"]);
const MAKES = /^(create_|design_compose|deep_research|run_code|COMPOSIO_MULTI)/;

/** "Not like that", "make it…", "next time…" about the work just shown. */
export function looksLikeCorrection(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (!t || t.length > 600) return false;
  return /(^|\s)(لا|لأ|مش كده|مش كدة|خليها|خليه|خلي|غير|غيّر|عدل|عدّل|شيل|احذف|ضيف|زود|زوّد|قلل|المرة الجاية|المره الجايه|بعد كده|دايما|دايمًا|من هنا ورايح|بدل ما|كان لازم|المفروض)(\s|$)|\b(no,|not like|instead|change|make it|remove|add|next time|from now on|always|should (be|have)|shorter|longer)\b/.test(t);
}

export interface LearnSignal {
  type: "new" | "improve";
  /** The skill to improve. */
  skill?: string;
}

export function learnFrom(o: { tools: string[]; toolErrors: number; skillUsed?: string; activeSkill?: string; userText: string; paid: boolean }): LearnSignal | undefined {
  if (!o.paid) return undefined;
  const skill = o.skillUsed ?? o.activeSkill;
  if (skill) return !o.skillUsed && looksLikeCorrection(o.userText) ? { type: "improve", skill } : undefined;
  const work = o.tools.filter((t) => !NOT_WORK.has(t));
  // Several kinds of work, or a made thing with research behind it: there is a method here.
  const isMethod = work.length >= 3 || (work.length >= 2 && work.some((t) => MAKES.test(t)));
  return isMethod && o.toolErrors <= 1 ? { type: "new" } : undefined;
}

export interface SkillDraft {
  name: string;
  description: string;
  body: string;
  /** For an improvement: what is different, in one line. */
  change?: string;
}

const WRITER = `You turn a piece of work Zamil (an AI agent) just did for a user into a reusable skill: instructions Zamil will follow when the user asks for this kind of work again.
- Write in the user's language. Describe the method, not this one case: replace specific names, dates and numbers with what to ask for or look up each time. Keep the user's lasting choices (format, tone, order, length, what to leave out).
- body: "Inputs" (what to ask for if missing), "Steps" (3-8 numbered, naming the kind of tool: web search, Excel file, connected email…), "Result" (exact shape), "Avoid" (mistakes the user corrected). Under 350 words.
- Never include private data from the work: names of people, addresses, email contents, amounts, account details.
- name: 2-4 words the user would naturally say. description: one sentence saying when to use it.
- Improving an existing skill: keep its name and everything that still holds, build the user's corrections in, and give "change": one short sentence in the user's language saying what is different.
Reply with JSON only: {"name":"…","description":"…","body":"…","change":"…"}`;

export function parseDraft(raw: string, keepName?: string): SkillDraft | null {
  try {
    const d = JSON.parse(/\{[\s\S]*\}/.exec(raw)?.[0] ?? "") as Record<string, unknown>;
    const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
    const name = keepName ?? s(d.name, 60);
    const body = s(d.body, 8_000);
    if (!name || body.length < 40) return null;
    return { name, description: s(d.description, 240) || name, body, ...(s(d.change, 300) ? { change: s(d.change, 300) } : {}) };
  } catch {
    return null;
  }
}

export async function draftSkill(
  auth: MetaAuth,
  model: string,
  input: { turns: { role: string; content: string }[]; steps: string[]; existing?: { name: string; description: string; body: string } },
  spend?: ToolContext["spend"],
): Promise<SkillDraft | null> {
  const r = await aiChat(auth, {
    model,
    reasoningEffort: "low",
    maxTokens: 1_500,
    messages: [
      { role: "system", content: WRITER },
      {
        role: "user",
        content: `${input.existing ? `<existing_skill name="${input.existing.name}">\n${input.existing.description}\n${input.existing.body}\n</existing_skill>\n\n` : ""}<work>\n${input.turns.map((t) => `${t.role === "user" ? "User" : "Zamil"}: ${t.content}`).join("\n\n")}\n</work>\n\nSteps Zamil took: ${input.steps.join(" → ") || "(none)"}`,
      },
    ],
  });
  spend?.(`skill:${r.model ?? model}`, usageMicros(r.model ?? model, r.usage), 1, billed(r.model ?? model, r.usage));
  return parseDraft(r.content, input.existing?.name);
}
