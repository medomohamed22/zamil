import { describe, expect, it } from "vitest";
import { budgetState } from "@/lib/ai/budget";
import { parseAiConfig, usesClaude, DEFAULT_AI_CONFIG } from "@/lib/ai/config";
import { costMicros, IMAGE_MICROS, META_SEARCH_MICROS } from "@/lib/ai/pricing";
import { EVAL_TASKS, evalPlan, gradeEval } from "@/lib/ai/eval";
import { DEEP_MODEL, DRIVER_MODEL, EXPERT_MODEL } from "@/lib/ai/models";
import { catalog, tierLimits, type Tier } from "@/lib/server/pi";

/** One of each, on the generous side of what we measured (17K-token prompts, 650-token replies). */
const COST = {
  // Two calls, 40% more tokens than measured on Meta (Claude counts Arabic differently).
  message: costMicros(DRIVER_MODEL, { prompt: 24_000, cached: 14_000, cacheWrite: 7_000, completion: 1_000 }),
  image: IMAGE_MICROS,
  smart: costMicros(EXPERT_MODEL, { prompt: 4_000, cached: 0, completion: 1_800 }),
  deep: costMicros(DEEP_MODEL, { prompt: 4_000, cached: 0, completion: 1_800 }),
  search: META_SEARCH_MICROS * 2 + 500,
  code: 1_000,
  app: 0,
};

describe("plan economics", () => {
  it("a pass used to every limit, every day, costs less than its price", () => {
    const limits = tierLimits();
    for (const item of catalog().filter((c) => c.id !== "images")) {
      const l = limits[item.id as Tier];
      const day = (Object.keys(COST) as (keyof typeof COST)[]).reduce((n, k) => n + COST[k] * l[k], 0);
      const share = (day * item.days) / (item.usd * 1_000_000);
      expect(share, `${item.id}: ${(share * 100).toFixed(0)}%`).toBeLessThan(0.9);
    }
    const pack = catalog().find((c) => c.id === "images")!;
    expect(50 * IMAGE_MICROS).toBeLessThan(pack.usd * 1_000_000 * 0.9);
  });

  it("saves near the pass price and stops before it", () => {
    const s = (usd: number) => ({ d7: usd * 1e6, d30: usd * 1e6, today_all: 0 });
    expect(budgetState("pro", s(5))).toBe("ok");
    expect(budgetState("pro", s(8))).toBe("saver");
    expect(budgetState("pro", s(9.2))).toBe("stop");
    expect(budgetState("weekly", { d7: 0, d30: 5e6, today_all: 0 })).toBe("ok");
    expect(budgetState("weekly", s(1.4))).toBe("stop");
    expect(budgetState("free", s(1))).toBe("ok");
    expect(budgetState("plus", null)).toBe("ok");
  });
});

describe("pricing", () => {
  it("prices cached, written and fresh tokens separately", () => {
    expect(costMicros("claude-haiku-5-5", { prompt: 15_000, cached: 12_000, cacheWrite: 3_000, completion: 500 })).toBe(120 + 375 + 250);
    expect(costMicros("claude-opus-5-6", { prompt: 1_000, cached: 0, completion: 1_000 })).toBe(24_000);
  });
  it("charges long Haiku prompts at the higher price and unknown models at the highest", () => {
    expect(costMicros("claude-haiku-5-5", { prompt: 200_000, cached: 0, completion: 0 })).toBe(100_000);
    expect(costMicros("mystery", { prompt: 1_000, cached: 0, completion: 0 })).toBe(4_000);
  });
});

describe("rollout", () => {
  it("defaults to Meta and ignores bad settings", () => {
    expect(parseAiConfig(undefined)).toEqual(DEFAULT_AI_CONFIG);
    expect(parseAiConfig({ mode: "everyone", percent: 900, dailyUsd: -4 })).toMatchObject({ mode: "meta", percent: 100, dailyUsd: 0.1 });
  });
  it("needs the key, then follows the mode", () => {
    const u = { uid: "u1", username: "someone" };
    const owner = { uid: "o", username: "medomohamed22" };
    delete process.env.ANTHROPIC_API_KEY;
    expect(usesClaude({ ...DEFAULT_AI_CONFIG, mode: "all" }, u)).toBe(false);
    process.env.ANTHROPIC_API_KEY = "test";
    expect(usesClaude(DEFAULT_AI_CONFIG, owner)).toBe(false);
    expect(usesClaude({ ...DEFAULT_AI_CONFIG, mode: "admin" }, owner)).toBe(true);
    expect(usesClaude({ ...DEFAULT_AI_CONFIG, mode: "admin" }, u)).toBe(false);
    const on = Array.from({ length: 1000 }, (_, i) => usesClaude({ ...DEFAULT_AI_CONFIG, mode: "percent", percent: 10 }, { uid: `u${i}` })).filter(Boolean).length;
    expect(on).toBeGreaterThan(60);
    expect(on).toBeLessThan(140);
    delete process.env.ANTHROPIC_API_KEY;
  });
});

describe("measurement set", () => {
  const task = (id: string) => EVAL_TASKS.find((t) => t.id === id)!;
  it("grades tools and text", () => {
    expect(gradeEval(task("ar-image"), "", ["generate_image"])).toBe(true);
    expect(gradeEval(task("ar-greeting"), "صباح النور", ["web_search"])).toBe(false);
    // 100000 at 2% a month over 12 months.
    const pay = Math.round((100_000 * 0.02) / (1 - 1.02 ** -12));
    expect(gradeEval(task("h-loan"), `القسط ${pay.toLocaleString("ar-EG")} جنيه`, [])).toBe(true);
    // 4-digit, all digits different, ends in 0 or 5.
    let n = 0;
    for (let i = 1000; i < 10_000; i += 5) if (new Set(String(i)).size === 4) n++;
    expect(gradeEval(task("h-count"), `ANSWER: ${n}`, [])).toBe(true);
    expect(gradeEval(task("h-logic"), "ANSWER: Mixed", [])).toBe(true);
  });
  it("runs the expensive models on hard tasks only", () => {
    expect(evalPlan().filter((p) => p.model === DEEP_MODEL).every((p) => p.task.startsWith("h-"))).toBe(true);
  });
});
