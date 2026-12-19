import { describe, expect, it } from "vitest";
import { slugify } from "@/lib/tools/documents/documents";

describe("slugify", () => {
  it("keeps Arabic titles", () => {
    expect(slugify("3 نصائح للنوم")).toBe("3-نصائح-للنوم");
  });
  it("falls back when no letter is left", () => {
    expect(slugify("3")).toBe("document");
    expect(slugify("!!!")).toBe("document");
  });
  it("lowercases Latin titles", () => {
    expect(slugify("Sales Report 2026!")).toBe("sales-report-2026");
  });
});
