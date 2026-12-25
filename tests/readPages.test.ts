import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatStreamRequest } from "@/lib/meta/client";

const seen: ChatStreamRequest[] = [];
vi.mock("@/lib/ai/chat", async (orig) => ({
  ...(await orig<object>()),
  aiChat: async (_a: unknown, req: ChatStreamRequest) => {
    seen.push(req);
    const markers = JSON.stringify(req.messages).match(/--- page \d+ ---/g) ?? [];
    return { content: markers.map((m) => `${m}\nنص`).join("\n"), toolCalls: [], finishReason: "stop", usage: { prompt_tokens: 3_000, completion_tokens: 500 }, model: req.model };
  },
}));
import { extractFile } from "@/lib/extract";
import { buildClaudeRequest } from "@/lib/claude/client";
import { countPdfPages, looksScanned, readScannedPdf } from "@/lib/server/readPages";

const menu = new Uint8Array(readFileSync("tests/fixtures/scanned-menu.pdf"));

describe("pages that are pictures", () => {
  beforeEach(() => {
    seen.length = 0;
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("are told apart from real text", async () => {
    const { text } = await extractFile(new Uint8Array(menu), "menu.pdf", "application/pdf");
    expect(looksScanned(text, 2)).toBe(true);
    expect(looksScanned("--- page 1 ---\nهذا عقد إيجار محل تجاري بين الطرف الأول والطرف الثاني لمدة ثلاث سنوات", 1)).toBe(false);
    expect(looksScanned(`--- page 1 ---\n${"\uE012\uE013a".repeat(60)}`, 1)).toBe(true);
  });
  it("are read a few at a time, in order, and charged", async () => {
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    for (let i = 0; i < 8; i++) doc.addPage([200, 200]);
    const bytes = await doc.save();
    expect(await countPdfPages(bytes)).toBe(8);
    const cost: number[] = [];
    const r = await readScannedPdf(bytes, 7, { add: (_k, m) => void cost.push(m) });
    expect(seen).toHaveLength(3);
    expect(r!.text.match(/--- page \d+ ---/g)).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `--- page ${n} ---`));
    expect(r!.info).toContain("first 7 of 8 pages");
    expect(cost).toHaveLength(3);
  });
  it("reach Claude as a PDF", async () => {
    await readScannedPdf(menu, 20, { add: () => {} });
    const req = JSON.stringify(buildClaudeRequest(seen[0]).messages);
    expect(req).toContain('"type":"document"');
    expect(req).toContain('"media_type":"application/pdf"');
  });
  it("are drawn as pictures for Meta once Claude has ended", async () => {
    vi.stubEnv("ZAMIL_CLAUDE_UNTIL", "2020-01-01T00:00:00Z");
    vi.stubEnv("META_API_KEY", "m");
    const r = await readScannedPdf(menu, 20, { add: () => {} });
    expect(r!.info).toContain("2 pages");
    expect(seen.every((q) => q.model === "muse-ember-1.1")).toBe(true);
    expect(JSON.stringify(seen[0].messages)).toContain("data:image/jpeg;base64,");
  });
  it("are left to the device when no reader is available", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("META_API_KEY", "");
    expect(await readScannedPdf(menu, 20, { add: () => {} })).toBeNull();
  });
});
