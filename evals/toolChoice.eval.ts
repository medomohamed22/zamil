/**
 * Live eval: does the model pick the right tool on the FIRST step?
 * Runs one model call per case (tools are not executed), so it is cheap.
 *   META_API_KEY=… npm run eval
 * Prints a score table; fails if accuracy drops under the threshold.
 */

import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "@/lib/agent/prompt";
import { baseUrlFromEnv, streamChat } from "@/lib/meta/client";
import { buildToolGroups, buildTools, routeGroups } from "@/lib/tools";
import { loadSkills } from "@/lib/skills/loader";
import type { Tool } from "@/lib/agent/types";

interface Case {
  prompt: string;
  /** Any of these tool names on step 1 is correct; [] means "answer directly". */
  expect: string[];
  /** Answering directly is also fine. */
  allowAnswer?: boolean;
}

const CASES: Case[] = [
  { prompt: "مرحبا، عامل ايه؟", expect: [] },
  { prompt: "اشرح لي الفرق بين TCP و UDP باختصار", expect: [] },
  { prompt: "ايه آخر أخبار سعر الدولار في مصر النهارده؟", expect: ["web_search", "currency_convert", "news"] },
  { prompt: "What is the latest stable version of Node.js?", expect: ["web_search"] },
  { prompt: "لخص لي المقال ده https://example.com/article", expect: ["web_fetch"] },
  { prompt: "ارسم قطة لابسة نضارة شمس على البحر", expect: ["generate_image", "load_skill"] },
  { prompt: "اعمل بوستر لمطعم شاورما اسمه الشامي مكتوب عليه خصم 20%", expect: ["generate_image", "load_skill", "design_compose", "load_tools", "todo_write"] },
  { prompt: "اعملي ملف PDF فيه 5 نصائح للمذاكرة", expect: ["create_pdf", "load_skill"] },
  { prompt: "Make me an Excel sheet of monthly expenses: rent 5000, food 3000, transport 1200 with a total", expect: ["create_xlsx"] },
  { prompt: "اعمل عرض باوربوينت من 5 شرايح عن الذكاء الاصطناعي في التعليم", expect: ["create_pptx", "load_skill", "todo_write"] },
  { prompt: "اكتب ايميل لمديري أطلب إجازة يوم الأحد", expect: ["draft_email", "load_skill"] },
  { prompt: "احسب 15% من 18750 وبعدين اطرحها من 18750", expect: ["calculate"] },
  { prompt: "افتكر إن اسمي محمد وبحب القهوة سادة", expect: ["memory_save"] },
  { prompt: "اعملي فيديو قصير لموج البحر وقت الغروب", expect: ["generate_video", "load_tools"] },
  { prompt: "اعمل بحث عن أفضل 3 لابتوبات للبرمجة 2026 وحطهم في ملف Word", expect: ["web_search", "todo_write", "load_skill"] },
  { prompt: "ترجم الجملة دي للإنجليزي: العلم نور", expect: [] },
  { prompt: "اكتب كود بايثون يقرأ ملف CSV ويطبع أول 5 صفوف", expect: [] },
  { prompt: "الجو عامل ايه في الإسكندرية بكرة؟", expect: ["weather", "load_tools"] },
  { prompt: "كام 250 دولار بالجنيه المصري؟", expect: ["currency_convert", "load_tools"] },
  { prompt: "فاضل كام يوم على رمضان 2027 لو بيبدأ 8 فبراير؟", expect: ["datetime", "calculate"] },
  { prompt: "اعمل رسم بياني للمبيعات: يناير 120 فبراير 150 مارس 90", expect: ["chart", "load_tools"] },
  { prompt: "مين هو نجيب محفوظ باختصار؟", expect: ["wikipedia", "load_tools"], allowAnswer: true },
  { prompt: "كام متر مربع في 3 فدان؟", expect: ["convert_units", "calculate", "load_tools"] },
  { prompt: "اعمل QR code لرابط موقعي https://zamil-two.vercel.app", expect: ["qr_code", "load_tools"] },
  { prompt: "Write a short Instagram caption for a coffee shop opening", expect: ["load_skill"], allowAnswer: true },
];

const KEY = process.env.META_API_KEY;
const THRESHOLD = 0.8;

describe.skipIf(!KEY)("tool choice (live)", () => {
  it(
    "chooses the right first tool",
    async () => {
      const tools = buildTools({ webSearch: true, memory: true });
      const groups = buildToolGroups();
      const prompt = buildSystemPrompt(tools, loadSkills(), new Date(), []);
      const results: { prompt: string; got: string[]; ok: boolean }[] = [];
      await Promise.all(
        CASES.map(async (c) => {
          const pre = routeGroups(c.prompt, false);
          const active: Tool[] = [...tools, ...groups.filter((g) => pre.includes(g.name)).flatMap((g) => g.tools)];
          const r = await streamChat(
            { apiKey: KEY as string, baseURL: baseUrlFromEnv() },
            {
              model: process.env.META_MODEL || "muse-ember-1.1",
              reasoningEffort: "low",
              promptCacheKey: "zamil-eval",
              messages: [
                { role: "system", content: prompt },
                { role: "user", content: c.prompt },
              ],
              tools: active.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.parameters } })),
            },
          );
          const got = r.toolCalls.map((t) => t.function.name);
          const ok =
            (c.expect.length === 0 || c.allowAnswer) && got.length === 0 ? true : got.some((g) => c.expect.includes(g));
          results.push({ prompt: c.prompt, got, ok });
        }),
      );
      const score = results.filter((r) => r.ok).length / results.length;
      console.table(results.map((r) => ({ ok: r.ok ? "✓" : "✗", prompt: r.prompt.slice(0, 50), tools: r.got.join(", ") || "(answer)" })));
      console.log(`tool-choice accuracy: ${(score * 100).toFixed(0)}%`);
      expect(score).toBeGreaterThanOrEqual(THRESHOLD);
    },
    180_000,
  );
});
