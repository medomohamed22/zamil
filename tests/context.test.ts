import { describe, expect, it } from "vitest";
import { fitToBudget, truncateForModel } from "@/lib/agent/context";
import { normalizeContent, normalizeTurns } from "@/lib/agent/request";
import { parseSearchOutput } from "@/lib/tools/webSearch";
import type { ChatTurn } from "@/lib/agent/types";

const img = { type: "image_url" as const, image_url: { url: "data:image/png;base64,AAAA" } };

describe("fitToBudget", () => {
  it("keeps the newest turns within the budget and starts with a user turn", () => {
    const turns: ChatTurn[] = [];
    for (let i = 0; i < 10; i++) {
      turns.push({ role: "user", content: "u".repeat(300) });
      turns.push({ role: "assistant", content: "a".repeat(300) });
    }
    turns.push({ role: "user", content: "last" });
    const out = fitToBudget(turns, { budget: 500 });
    expect(out[out.length - 1].content).toBe("last");
    expect(out[0].role).toBe("user");
    expect(out.length).toBeLessThan(turns.length);
  });

  it("always keeps the last user turn even if it is over budget", () => {
    const out = fitToBudget([{ role: "user", content: "x".repeat(10_000) }], { budget: 10 });
    expect(out).toHaveLength(1);
  });

  it("drops images from older user turns", () => {
    const turns: ChatTurn[] = [
      { role: "user", content: [{ type: "text", text: "old" }, img] },
      { role: "assistant", content: "ok" },
      { role: "user", content: [{ type: "text", text: "mid" }, img] },
      { role: "assistant", content: "ok" },
      { role: "user", content: [{ type: "text", text: "new" }, img] },
    ];
    const out = fitToBudget(turns, { budget: 100_000, keepImagesForLastUserTurns: 2 });
    expect(typeof out[0].content).toBe("string");
    expect(Array.isArray(out[2].content)).toBe(true);
    expect(Array.isArray(out[4].content)).toBe(true);
  });
});

describe("request normalization", () => {
  it("rejects non-image data URLs and caps images", () => {
    const parts = normalizeContent([
      { type: "text", text: " hi " },
      { type: "image_url", image_url: { url: "data:text/html;base64,AAAA" } },
      ...Array.from({ length: 7 }, () => img),
    ]);
    expect(Array.isArray(parts) && parts.filter((p) => p.type === "image_url")).toHaveLength(5);
    expect(Array.isArray(parts) && parts[0]).toEqual({ type: "text", text: "hi" });
  });

  it("drops empty and malformed turns", () => {
    expect(normalizeTurns([null, { role: "user", content: "  " }, { role: "assistant", content: "a" }, { role: "x", content: "u" }])).toEqual([
      { role: "assistant", content: "a" },
      { role: "user", content: "u" },
    ]);
  });
});

describe("truncateForModel", () => {
  it("leaves short text alone and marks truncation", () => {
    expect(truncateForModel("abc", 10)).toBe("abc");
    expect(truncateForModel("x".repeat(20), 10)).toMatch(/truncated 10 characters/);
  });
});

describe("parseSearchOutput", () => {
  it("collects text and unique http(s) sources", () => {
    const r = parseSearchOutput({
      output: [
        { type: "web_search_call", results: [{ url: "https://a.com", title: "A" }, { url: "javascript:alert(1)" }] },
        {
          type: "message",
          content: [{ type: "output_text", text: "Answer", annotations: [{ type: "url_citation", url: "https://a.com" }, { type: "url_citation", url: "https://b.com", title: "B" }] }],
        },
      ],
    });
    expect(r.text).toBe("Answer");
    expect(r.sources.map((s) => s.url)).toEqual(["https://a.com", "https://b.com"]);
  });
});
