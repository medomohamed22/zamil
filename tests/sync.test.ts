import { describe, expect, it } from "vitest";
import { mergeChats, unionById } from "@/lib/client/sync";
import type { ChatConversation } from "@/lib/agents";

const chat = (id: string, updatedAt: number, title = id): ChatConversation => ({ id, title, messages: [], createdAt: 0, updatedAt });

describe("cloud sync merge", () => {
  it("keeps the newest copy of each chat and the union of both sides", () => {
    const out = mergeChats([chat("a", 5, "local"), chat("b", 1)], [chat("a", 3, "remote"), chat("c", 9)]);
    expect(out.map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(out.find((c) => c.id === "a")?.title).toBe("local");
    expect(mergeChats([chat("a", 1, "local")], [chat("a", 2, "remote")])[0].title).toBe("remote");
  });
  it("unions memories by id, local first", () => {
    expect(unionById([{ id: "1", text: "x" }], [{ id: "1", text: "y" }, { id: "2", text: "z" }])).toEqual([
      { id: "1", text: "x" },
      { id: "2", text: "z" },
    ]);
  });
});
