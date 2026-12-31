import { describe, expect, it } from "vitest";
import { KEEP, ledgerOf, WINDOW } from "@/lib/agent/compact";
import { fitToBudget } from "@/lib/agent/context";
import type { ChatTurn } from "@/lib/agent/types";

describe("the chat's window", () => {
  it("is tidied well below its size, so it isn't tidied again at once", () => {
    const turns: ChatTurn[] = Array.from({ length: 80 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "كلمة ".repeat(700), id: `m${i}` }));
    expect(fitToBudget(turns, { budget: WINDOW }).length).toBeLessThan(80);
    const kept = fitToBudget(turns, { budget: KEEP });
    expect(kept.length).toBeGreaterThan(10);
    expect(KEEP).toBeLessThan(WINDOW / 2);
  });
  it("keeps every id with what it was for, over several tidyings", () => {
    const first = ledgerOf(null, [
      { role: "user", content: "اعمل لوجو لجلال" },
      { role: "assistant", content: "تم.\n\n[image id: img_aaaaaaaaaaaa]\n[Galal.svg = file_bbbbbbbbbb: open it with this id in the workshop]" },
    ]);
    expect(first).toEqual(['- img_aaaaaaaaaaaa: made for "اعمل لوجو لجلال"', '- file_bbbbbbbbbb (Galal.svg): made for "اعمل لوجو لجلال"']);
    const memory = `## Done\nx\n\n## Files and pictures so far (ids still work)\n${first.join("\n")}`;
    const next = ledgerOf(memory, [{ role: "user", content: "خليه بني" }, { role: "assistant", content: "[image id: img_cccccccccccc]" }]);
    expect(next).toHaveLength(3);
    expect(next[0]).toContain("img_aaaaaaaaaaaa");
    expect(next[2]).toContain("خليه بني");
  });
});

describe("tidying a very long chat", () => {
  it("leaves no message out, the first ones least of all", async () => {
    const { allTurnsAsText } = await import("@/lib/agent/compact");
    const turns = [{ role: "user" as const, content: "رقمي 01012345678 والافتتاح يوم 17 يناير" }, ...Array.from({ length: 140 }, (_, i) => ({ role: (i % 2 ? "user" : "assistant") as "user" | "assistant", content: `رسالة ${i} ` + "كلام طويل ".repeat(400) }))];
    const t = allTurnsAsText(turns);
    expect(t.length).toBeLessThanOrEqual(170_000);
    expect(t).toContain("01012345678");
    for (const i of [0, 70, 139]) expect(t).toContain(`رسالة ${i} `);
  });
});
