import { describe, expect, it } from "vitest";
import { brandNote } from "@/lib/tools/kit";
import { lessonsNote } from "@/lib/server/lessons";
import { routeGroups } from "@/lib/tools";

describe("brand, mockups and the rest of the kit", () => {
  it("tells the model about a saved brand, and nothing without one", () => {
    expect(brandNote(null)).toBe("");
    const n = brandNote({ name: "نور موبايل", colors: { main: "#111111", accent: "#ffcc00" }, contact: { phone: "0100" } });
    expect(n).toContain("نور موبايل");
    expect(n).toContain("phone: 0100");
    expect(n).toContain('"brand"');
  });
  it("puts approved lessons on one line each", () => {
    expect(lessonsNote([])).toBe("");
    expect(lessonsNote(["When a\nb do c."])).toContain("- When a b do c.");
  });
  it("opens the workshop for these requests", () => {
    for (const q of ["اعملي هوية بصرية كاملة", "وريني اللوجو على كوب", "عايز موك اب", "اعمل زي ده لمحلي", "حط علامة مائية على كل الصور", "إعلان للمنتج ده", "make one like this"]) expect(routeGroups(q, false), q).toContain("workshop");
  });
});

describe("make one like this", () => {
  it("is told from other requests", async () => {
    const { asksLike } = await import("@/lib/agent/words");
    for (const q of ["عاجبني التصميم ده، اعملي زيه لافتتاح محل", "صممي واحد بنفس الستايل", "make a poster like this"]) expect(asksLike(q), q).toBe(true);
    for (const q of ["اعملي بوستر لمحل موبايلات", "غير لون التصميم ده", "عايز صورة قطة"]) expect(asksLike(q), q).toBe(false);
  });
});
