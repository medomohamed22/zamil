import { describe, expect, it } from "vitest";
import { normalizeWord, relevantExcerpt, splitParts } from "@/lib/client/docSearch";

const filler = (n: number) => Array.from({ length: n }, (_, i) => `فقرة عامة رقم ${i} عن موضوعات متنوعة لا علاقة لها بالسؤال.`).join(" ");

describe("relevantExcerpt", () => {
  it("returns short documents whole", () => {
    expect(relevantExcerpt("hello", "q", 100)).toEqual({ text: "hello", excerpted: false });
  });

  it("keeps the beginning and finds the part that answers the question", () => {
    const doc = `عنوان التقرير\n\n${filler(400)}\n\nسياسة الاسترجاع: يمكن إرجاع المنتج خلال 14 يوماً من الشراء.\n\n${filler(400)}`;
    const r = relevantExcerpt(doc, "ما هي سياسة الاسترجاع؟", 6000);
    expect(r.excerpted).toBe(true);
    expect(r.text).toContain("عنوان التقرير");
    expect(r.text).toContain("14 يوماً");
    expect(r.text.length).toBeLessThan(6000 + 400);
  });

  it("works for English", () => {
    const doc = `Title\n\n${"Lorem ipsum dolor sit amet. ".repeat(600)}\n\nThe warranty lasts two years.\n\n${"Lorem ipsum dolor sit amet. ".repeat(600)}`;
    expect(relevantExcerpt(doc, "How long is the warranty?", 5000).text).toContain("two years");
  });
});

describe("helpers", () => {
  it("normalises Arabic letters and the article", () => {
    expect(normalizeWord("الإسترجاع")).toBe(normalizeWord("استرجاع"));
    expect(normalizeWord("مدرسة")).toBe("مدرسه");
  });
  it("splits into parts no longer than the limit", () => {
    expect(splitParts("x".repeat(5000)).every((p) => p.length <= 1501)).toBe(true);
  });
});
