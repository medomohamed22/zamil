import { describe, expect, it } from "vitest";
import { chatIsDead, emptyTombs, mergeTombs, normalizeTombs, withoutDead } from "@/lib/client/tombstones";

describe("tombstones", () => {
  it("keeps chats when nothing was deleted", () => {
    expect(chatIsDead(emptyTombs(), { id: "a" })).toBe(false);
    expect(chatIsDead(emptyTombs(), { id: "a", updatedAt: 5 })).toBe(false);
  });
  it("hides deleted ids and chats older than a delete-all", () => {
    const now = Date.now();
    const t = { ...emptyTombs(), chat: { x: now }, chatAll: now - 1000 };
    expect(chatIsDead(t, { id: "x", updatedAt: now + 5 })).toBe(true);
    expect(chatIsDead(t, { id: "old", updatedAt: now - 2000 })).toBe(true);
    expect(chatIsDead(t, { id: "new", updatedAt: now })).toBe(false);
  });
  it("merges with the later time and drops entries older than 60 days", () => {
    const now = Date.now();
    const a = normalizeTombs({ memory: { m: now - 10, old: now - 61 * 86_400_000 }, chatAll: 3 }, now);
    const b = normalizeTombs({ memory: { m: now }, project: { p: now }, chatAll: 7 }, now);
    const m = mergeTombs(a, b);
    expect(m.memory).toEqual({ m: now });
    expect(m.project).toEqual({ p: now });
    expect(m.chatAll).toBe(7);
    expect(withoutDead([{ id: "m" }, { id: "k" }], m.memory)).toEqual([{ id: "k" }]);
  });
  it("ignores malformed data", () => {
    expect(normalizeTombs({ chat: { a: "x" }, chatAll: "y" })).toEqual(emptyTombs());
    expect(normalizeTombs(null)).toEqual(emptyTombs());
  });
});
