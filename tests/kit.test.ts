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
