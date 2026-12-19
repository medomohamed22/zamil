import { describe, expect, it } from "vitest";
import { linePieces } from "@/lib/tools/documents/arabic";

describe("linePieces bidi order", () => {
  it("keeps a run of Latin words in reading order inside an Arabic line", () => {
    const texts = linePieces("عبر منصة Pi Network اليوم").map((p) => p.text);
    // Visual order, left to right: اليوم, Pi, Network, منصة, عبر
    expect(texts.slice(1, 3)).toEqual(["Pi", "Network"]);
    expect(texts).toHaveLength(5);
  });

  it("leaves English lines in logical order", () => {
    expect(linePieces("Hello Pi world").map((p) => p.text)).toEqual(["Hello", "Pi", "world"]);
  });
});
