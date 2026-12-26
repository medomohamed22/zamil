import { afterEach, describe, expect, it, vi } from "vitest";
import { assessDifficulty, effortFor, needsExpert } from "@/lib/tools";
import { budgetState } from "@/lib/ai/budget";
import { claudeEnded, claudeEnds, claudeReady, driverModel, expertModel, parseAiConfig, usesClaude, DEFAULT_AI_CONFIG } from "@/lib/ai/config";
import { costMicros, IMAGE_MICROS, META_SEARCH_MICROS } from "@/lib/ai/pricing";
import { EVAL_TASKS, evalPlan, gradeEval } from "@/lib/ai/eval";
import { DRIVER_MODEL, EXPERT_MODEL, META_EXPERT_MODEL } from "@/lib/ai/models";
import { catalog, tierLimits, type Tier } from "@/lib/server/pi";

/** One of each, on the generous side of what we measured (17K-token prompts, 650-token replies). */
const COST = {
  // Two calls, 40% more tokens than measured on Meta (Claude counts Arabic differently).
  message: costMicros(DRIVER_MODEL, { prompt: 24_000, cached: 14_000, cacheWrite: 7_000, completion: 1_000 }),
  image: IMAGE_MICROS,
  smart: costMicros(EXPERT_MODEL, { prompt: 4_000, cached: 0, completion: 1_800 }),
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

describe("the owner's bill", () => {
  it("adds up calls of the same model and keeps input and output apart", async () => {
    const { SpendMeter } = await import("@/lib/ai/spend");
    const { billed, usageMicros } = await import("@/lib/ai/chat");
    const m = new SpendMeter();
    const u = { prompt_tokens: 10_000, completion_tokens: 400, prompt_tokens_details: { cached_tokens: 8_000, cache_write_tokens: 2_000 } };
    for (let i = 0; i < 2; i++) m.add("chat:claude-haiku-5-5", usageMicros("claude-haiku-5-5", u), 1, billed("claude-haiku-5-5", u));
    m.add("image", IMAGE_MICROS);
    const b = m.bill();
    expect(b.lines[0]).toMatchObject({ calls: 2, input: 20_000, cached: 16_000, output: 800, inMicros: 660, outMicros: 400, micros: 1_060 });
    expect(b.micros).toBe(11_060);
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
    process.env.ZAMIL_ADMIN_UID = "o";
    expect(usesClaude(DEFAULT_AI_CONFIG, owner)).toBe(false);
    expect(usesClaude({ ...DEFAULT_AI_CONFIG, mode: "admin" }, owner)).toBe(true);
    expect(usesClaude({ ...DEFAULT_AI_CONFIG, mode: "admin" }, u)).toBe(false);
    expect(usesClaude({ ...DEFAULT_AI_CONFIG, mode: "admin" }, { ...owner, uid: "other" })).toBe(false);
    delete process.env.ZAMIL_ADMIN_UID;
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
    expect(evalPlan().filter((p) => p.model === META_EXPERT_MODEL).every((p) => p.task.startsWith("h-"))).toBe(true);
  });
});

describe("the end of the Claude credit", () => {
  const all = { ...DEFAULT_AI_CONFIG, mode: "all" as const };
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it("moves everyone to Meta after 11 January, Cairo time, with no deploy", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-11T23:59:00+02:00"));
    expect(usesClaude(all, { uid: "u" })).toBe(true);
    vi.setSystemTime(new Date("2027-01-12T00:00:00+02:00"));
    expect(claudeReady()).toBe(false);
    expect(usesClaude(all, { uid: "u" })).toBe(false);
    expect([driverModel(false), expertModel(false)]).toEqual(["muse-ember-1.1", "muse-spark-1.3"]);
    expect([driverModel(true), expertModel(true)]).toEqual(["claude-haiku-5-5", "claude-sonnet-5-6"]);
  });
  it("can be moved or switched off", () => {
    expect(claudeEnds("never")).toBeNull();
    expect(claudeEnds("2027-02-01T00:00:00Z")).toBe(Date.parse("2027-02-01T00:00:00Z"));
    expect(claudeEnds("nonsense")).toBe(claudeEnds(undefined));
    vi.stubEnv("ZAMIL_CLAUDE_UNTIL", "never");
    expect(claudeEnded(Date.parse("2030-01-01"))).toBe(false);
  });
});

describe("how hard a request is", () => {
  it("sets the effort: normal or medium", () => {
    expect(effortFor(assessDifficulty("صباح الخير"))).toBe("low");
    expect(effortFor(assessDifficulty("اشرحلي قانون نيوتن"))).toBe("medium");
  });
  it("sends only really hard questions to the strong model", () => {
    expect(needsExpert("حلل العرضين دول بعمق وبالارقام")).toBe(true);
    expect(needsExpert("اثبت ان جذر 2 عدد غير نسبي")).toBe(true);
    for (const q of ["ازيك", "اشرحلي قانون نيوتن", "ترجم الجملة دي", "اعمل دراسة جدوى في ملف وورد", "اعملي لعبة"]) expect(needsExpert(q), q).toBe(false);
  });
});
