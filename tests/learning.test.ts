import { describe, expect, it } from "vitest";
import { learnFrom, looksLikeCorrection, parseDraft } from "@/lib/agent/learn";
import { isStale, memoryLine, mergeMemories, revise, untilOf } from "@/lib/agent/memoryItem";
import { parseTidy } from "@/lib/agent/memoryTidy";
import { parseOps } from "@/lib/agent/memoryExtract";
import { GROUP_GUIDES, systemPromptParts } from "@/lib/agent/prompt";
import { parseMemories } from "@/lib/agent/request";
import { runAgent } from "@/lib/agent/loop";
import type { MemoryItem } from "@/lib/agent/types";
import type { ChatStreamRequest, ChatStreamResult } from "@/lib/meta/client";
import { applyMemoryOps, applyTidy, tidyDue, undoTidy } from "@/lib/client/memory";
import { buildToolGroups, routeGroups } from "@/lib/tools";
import { confirmation } from "@/lib/tools/automation";
import { citeLinks } from "@/lib/tools/webSearch";
import { memorySaveTool } from "@/lib/tools/memory";

const DAY = 86_400_000;
const T = Date.parse("2026-12-23T12:00:00Z");
const m = (id: string, text: string, x: Partial<MemoryItem> = {}): MemoryItem => ({ id: `m_${id}`, text, source: "auto", updatedAt: T - DAY, ...x });

describe("dated memory", () => {
  it("keeps the past when life changed, and forgets it when it was wrong", () => {
    const cairo = m("city1", "المستخدم ساكن في القاهرة", { at: Date.parse("2026-05-01") });
    const moved = revise(cairo, { text: "المستخدم ساكن في دبي" }, "changed", T);
    expect(memoryLine(moved, T)).toBe('- [m_city1] (since 2026-12) المستخدم ساكن في دبي (before: "المستخدم ساكن في القاهرة" until 2026-12)');
    expect(revise(cairo, { text: "x y z" }, "corrected", T).was).toBeUndefined();
    let many = cairo;
    for (let i = 0; i < 6; i++) many = revise(many, { text: `v${i}` }, "changed", T + i);
    expect(many.was).toHaveLength(3);
  });

  it("ends with its date, then fades", () => {
    const exam = m("exam1", "عنده امتحان", { until: untilOf("2026-12-20") });
    expect(memoryLine(exam, T)).toContain("ended 2026-12-20");
    expect(isStale(exam, T)).toBe(false);
    expect(isStale(exam, T + 15 * DAY)).toBe(true);
    expect(untilOf("next week")).toBeUndefined();
    const tools = [{ name: "memory_save" }] as never;
    expect(systemPromptParts(tools, [], new Date(T), [exam]).volatile).toContain("عنده امتحان");
    expect(systemPromptParts(tools, [], new Date(T + 15 * DAY), [exam]).volatile).not.toContain("عنده امتحان");
  });

  it("goes from the model's answer to the list, and survives the trip to the server", () => {
    const old = [m("job01", "المستخدم محاسب")];
    const ops = parseOps('{"add":[{"text":"المستخدم مسافر لندن","kind":"other","until":"2027-01-10"}],"update":[{"id":"m_job01","text":"المستخدم مدير مالي","how":"changed"}]}', old, false);
    const { memories } = applyMemoryOps(old, ops);
    expect(memories[0].was?.[0].text).toBe("المستخدم محاسب");
    expect(memories[1].until).toBe(untilOf("2027-01-10"));
    expect(parseMemories(memories)).toEqual(memories);
    expect(parseMemories([{ id: "m_abcd1", text: "x", at: "bad", was: [{ text: 1 }], until: -5 }])).toEqual([{ id: "m_abcd1", text: "x" }]);
  });

  it("the save tool can replace a memory, even when the list is full", async () => {
    const memories = Array.from({ length: 50 }, (_, i) => m(`full${i}`, `fact ${i}`));
    const r = await memorySaveTool.run({ fact: "new city", replaces: "m_full3" }, { memories } as never);
    expect(r.memory).toMatchObject({ action: "saved", item: { id: "m_full3", text: "new city", was: [{ text: "fact 3" }] } });
    expect(memories).toHaveLength(50);
    await expect(memorySaveTool.run({ fact: "one more" }, { memories } as never)).rejects.toThrow("full");
  });

  it("the newest version wins between devices", () => {
    const merged = mergeMemories([m("a0001", "old", { updatedAt: 1 }), m("b0001", "mine", { updatedAt: 9 })], [m("a0001", "new", { updatedAt: 5 }), m("b0001", "theirs", { updatedAt: 2 }), m("c0001", "extra")]);
    expect(merged.map((x) => x.text)).toEqual(["new", "mine", "extra"]);
  });
});

describe("weekly tidy-up", () => {
  const list = [m("a0001", "محاسب"), m("b0001", "بيشتغل في مكتب محاسبة في طنطا", { source: "user", at: T - 90 * DAY }), m("c0001", "طلب بوستر مرة"), m("d0001", "بيحب الردود القصيرة"), m("e0001", "اسمه كريم", { source: "user" }), m("f0001", "بيستخدم Excel")];

  it("accepts sensible plans only", () => {
    const plan = parseTidy('{"merge":[{"ids":["m_a0001","m_b0001"],"text":"محاسب في مكتب محاسبة في طنطا","kind":"work"},{"ids":["m_nope","m_c0001"],"text":"xxxx"}],"remove":["m_c0001","m_e0001","m_zzz"],"summary":"أنت محاسب."}', list)!;
    expect(plan.merge).toHaveLength(1);
    // Asked-for memories are never removed.
    expect(plan.remove).toEqual(["m_c0001"]);
    expect(parseTidy('{"merge":[],"remove":["m_a0001","m_c0001","m_d0001","m_f0001"],"summary":""}', list)).toBeNull();
    expect(parseTidy("sorry", list)).toBeNull();
  });

  it("applies, keeps dates, leaves fresh edits alone and can be undone", () => {
    const plan = { merge: [{ ids: ["m_a0001", "m_b0001"], text: "محاسب في طنطا", kind: "work" as const }], remove: ["m_c0001"], summary: "" };
    const r = applyTidy(list, plan, T, T);
    expect(r).toMatchObject({ merged: 2, removed: 1 });
    expect(r.memories.map((x) => x.id)).toEqual(["m_b0001", "m_d0001", "m_e0001", "m_f0001"]);
    expect(r.memories[0]).toMatchObject({ source: "user", at: T - 90 * DAY, text: "محاسب في طنطا" });
    const edited = list.map((x) => (x.id === "m_a0001" ? { ...x, updatedAt: T + 5 } : x));
    expect(applyTidy(edited, plan, T, T + 9).merged).toBe(0);
    const later = m("new01", "learned later");
    const back = undoTidy([...r.memories, later], list, T);
    expect(back.map((x) => x.text)).toEqual([...list.map((x) => x.text), "learned later"]);
    // Deleted ids can't come back; they return under new ones.
    expect(back.some((x) => x.id === "m_c0001")).toBe(false);
  });

  it("runs once a week, when there is something to tidy", () => {
    expect(tidyDue(list, null, T)).toBe(true);
    expect(tidyDue(list, { at: T - 3 * DAY, summary: "", merged: 0, removed: 0 }, T)).toBe(false);
    expect(tidyDue(list.slice(0, 5), null, T)).toBe(false);
  });
});

describe("learning from work", () => {
  const base = { toolErrors: 0, userText: "", paid: true };
  it("offers a skill only when there is a method", () => {
    expect(learnFrom({ ...base, tools: ["web_search", "create_xlsx"] })).toEqual({ type: "new" });
    expect(learnFrom({ ...base, tools: ["think", "todo_write", "create_pdf"] })).toBeUndefined();
    expect(learnFrom({ ...base, tools: ["schedule_create", "datetime", "load_tools"] })).toBeUndefined();
    expect(learnFrom({ ...base, tools: ["web_search", "create_xlsx"], toolErrors: 3 })).toBeUndefined();
    expect(learnFrom({ ...base, tools: ["web_search", "create_xlsx"], paid: false })).toBeUndefined();
  });
  it("offers to improve the skill when the user corrects its result", () => {
    expect(learnFrom({ ...base, tools: ["create_xlsx"], activeSkill: "تقرير", userText: "خليها جدول واحد بس" })).toEqual({ type: "improve", skill: "تقرير" });
    expect(learnFrom({ ...base, tools: ["web_search", "create_xlsx"], activeSkill: "تقرير", userText: "شكرا" })).toBeUndefined();
    expect(learnFrom({ ...base, tools: ["web_search", "create_xlsx"], skillUsed: "تقرير" })).toBeUndefined();
    expect(looksLikeCorrection("next time make it shorter")).toBe(true);
    expect(looksLikeCorrection("تمام تسلم")).toBe(false);
  });
  it("keeps the skill's name when improving and refuses empty drafts", () => {
    const body = "1. ابحث عن الأسعار\n2. اعمل ملف Excel\n3. اكتب ملخص قصير";
    expect(parseDraft(JSON.stringify({ name: "اسم تاني", description: "d", body, change: "أقصر" }), "تقرير")).toMatchObject({ name: "تقرير", change: "أقصر" });
    expect(parseDraft('{"name":"x","body":"short"}')).toBeNull();
  });
});

describe("sources", () => {
  it("turns links into numbers and drops the provider's own ones", () => {
    const list = [{ n: 4, url: "https://a.com/x" }];
    expect(citeLinks("السعر 10 [1] [موقع](https://a.com/x). و20 [آخر](https://b.com).", list)).toBe("السعر 10 [4]. و20 (آخر).");
  });
});

describe("simple requests stay simple", () => {
  it("understands every way of asking for a reminder", () => {
    for (const t of ["فكرني بعد دقيقة اشرب ماء", "فكّرني بكرة", "ذكرني الساعة 5", "نبهني بعد ساعة", "صحيني 7 الصبح", "remind me at 5"]) expect(routeGroups(t, false), t).toContain("automation");
  });
  it("confirms a reminder without another model call", () => {
    const next = new Date("2026-12-23T12:18:00Z");
    const o = { kind: "reminder" as const, title: "اشرب الماء", next, days: null, tz: "Africa/Cairo", now: new Date(T) };
    expect(confirmation({ ...o, lang: "ar" })).toMatch(/^تم ✅ سأذكّرك «اشرب الماء» اليوم الساعة 2:18/);
    expect(confirmation({ ...o, lang: "en", days: [0, 1, 2, 3, 4, 5, 6], next: new Date("2026-12-24T06:00:00Z") })).toContain("every day at 8:00");
  });
  it("sends a group's instructions only when the group is loaded", async () => {
    const files = buildToolGroups().find((g) => g.name === "files")!;
    expect(files.guide).toBe(GROUP_GUIDES.files);
    expect(systemPromptParts([]).fixed).not.toContain("COMPOSIO_SEARCH_TOOLS");
    const seen: ChatStreamRequest[] = [];
    const chat = async (_a: unknown, req: ChatStreamRequest): Promise<ChatStreamResult> => {
      seen.push(JSON.parse(JSON.stringify(req)));
      return seen.length === 1 ? { content: "", toolCalls: [{ id: "1", type: "function", function: { name: "load_tools", arguments: '{"group":"files"}' } }], finishReason: "tool_calls" } : { content: "ok", toolCalls: [], finishReason: "stop" };
    };
    const base = { auth: { apiKey: "k" }, model: "claude-haiku-5-5", thinking: "low" as const, systemPrompt: "s", turns: [{ role: "user" as const, content: "x" }], tools: [], toolGroups: [files], emit: () => {}, chat: chat as never };
    await runAgent(base);
    expect(JSON.stringify(seen[0].messages)).not.toContain("never placeholders");
    expect(JSON.stringify(seen[1].messages)).toContain("never placeholders");
    seen.length = 1;
    await runAgent({ ...base, preloadGroups: ["files"] });
    expect(seen[1].messages[0]).toMatchObject({ role: "system", volatile: expect.stringContaining("never placeholders") });
  });
});
