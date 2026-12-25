import { describe, expect, it } from "vitest";
import { cleanCase, evalPlan, gradeEval } from "@/lib/ai/eval";
import { toolLabel } from "@/lib/client/toolLabels";
import { redact } from "@/lib/redact";
import { dislikeRow } from "@/lib/server/quality";

describe("cleaning a reported message", () => {
  it("removes mails, phones, ids and link details, also in Arabic digits", () => {
    const r = redact("ابعت لـ ali.h@mail.com او 0100 123 4567 او ٠١٠٠١٢٣٤٥٦٧، بطاقة 29801011234567، https://x.com/u/ali?token=abc و @ali_h وحساب EG38 0019 0005 0000 0000 2631 8000 2");
    for (const s of ["ali", "4567", "٤٥٦٧", "2980", "token", "2631"]) expect(r).not.toContain(s);
    expect(r).toContain("https://x.com/…");
  });
  it("removes a name the person gave as theirs", () => {
    expect(redact("انا اسمي كريم عادل وعايز خطاب")).not.toContain("كريم");
    expect(redact("Hi, my name is Omar Said and I need help")).toBe("Hi, my name is […] and I need help");
  });
  it("keeps what the mistake is about", () => {
    const t = "المبيعات 1,250,000 جنيه بزيادة 25% سنة 2026، والقسط 9456 على 12 شهر من 10:30 الى 12:45";
    expect(redact(t)).toBe(t);
  });
  it("stores the words only when they were attached", () => {
    const row = dislikeRow("u", { reason: "wrong", comment: "رقمي 01001234567", tools: ["weather", "weather", "bad name!", 3], client: "web" });
    expect(row).toMatchObject({ kind: "dislike", question: undefined, answer: undefined, tools: ["weather"], comment: "رقمي [number]" });
  });
});

describe("tests made from mistakes", () => {
  it("accepts only cases that can be graded", () => {
    expect(cleanCase(null)).toBeNull();
    expect(cleanCase({ prompt: "x" })).toBeNull();
    expect(cleanCase({ prompt: "x", tool: ["rm_rf"] })).toBeNull();
    expect(cleanCase({ prompt: " x ", tool: ["weather", "live_info"], noTool: true, junk: 1 })).toEqual({ prompt: "x", tool: ["live_info"] });
  });
  it("grades words, forbidden words and tools", () => {
    const words = { id: "c_1", prompt: "p", include: ["القاهرة", "Cairo"], exclude: ["اسكندرية"] };
    expect(gradeEval(words, "العاصمة هي القاهره", [])).toBe(true);
    expect(gradeEval(words, "القاهرة وليس الإسكندرية", [])).toBe(false);
    expect(gradeEval(words, "لا أعرف", [])).toBe(false);
    expect(gradeEval({ id: "c_2", prompt: "p", tool: ["live_info"] }, "", ["live_info"])).toBe(true);
    expect(gradeEval({ id: "c_3", prompt: "p", noTool: true }, "رد", ["web_search"])).toBe(false);
    expect(gradeEval({ id: "c_3", prompt: "p", noTool: true }, "رد", [])).toBe(true);
  });
  it("doesn't count the suggestion buttons as part of the answer", () => {
    const t = { id: "x", prompt: "p", noTool: true, match: /^[^\p{L}]*قصير[^\p{L}]*$/u };
    expect(gradeEval(t, "قصير\n\n<<suggest: معنى كلمة قصير | ترجم قصير>>", [])).toBe(true);
    expect(gradeEval(t, "عكسها قصير", [])).toBe(false);
  });
  it("adds them to the measurement", () => {
    expect(evalPlan([words()]).length).toBe(evalPlan().length + 2);
    function words() { return { id: "c_1", prompt: "p", noTool: true }; }
  });
});

describe("what the person sees while a program runs", () => {
  it("is in words", () => expect(toolLabel("run_steps", "en", "web_fetch ×4 · weather ×2").label).toMatch(/^[A-Z][^_]+ ×4 · [^_]+ ×2$/));
});
