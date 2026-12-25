import { describe, expect, it } from "vitest";
import { splitParts } from "@/lib/client/docSearch";
import { parseNotes } from "@/lib/server/fileNotes";

describe("notes for library files", () => {
  it("reads one line per part and drops the rest", () => {
    const r = parseNotes("Here:\n21 | موعد صرف المرتبات | الراتب، القبض\n**22** | دفع\n23|a|b, c|\n99 | not asked | x\n21 | again | y", 21, 3);
    expect([...r]).toEqual([[21, "موعد صرف المرتبات | الراتب، القبض"], [23, "a | b, c"]]);
  });
  it("repeats the end of a part at the start of the next, from a whole sentence", () => {
    const text = Array.from({ length: 200 }, (_, i) => `الجملة رقم ${i} هنا.`).join(" ");
    const [plain, over] = [splitParts(text), splitParts(text, 200)];
    expect(over.length).toBe(plain.length);
    expect(over[0]).toBe(plain[0]);
    expect(over[1].endsWith(plain[1])).toBe(true);
    expect(over[1].length).toBeGreaterThan(plain[1].length + 100);
    expect(over[1]).toMatch(/^الجملة/);
  });
});
