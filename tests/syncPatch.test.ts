import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/client/pi", () => ({
  sessionToken: () => "tok",
  readSession: () => ({ user: { uid: "u1", username: "x" } }),
  clearSession: () => {},
}));

import { forgetSynced, pushChats } from "@/lib/client/sync";
import type { ChatConversation } from "@/lib/agents";

const bodies: Record<string, unknown>[] = [];
let needFull: string[] = [];

beforeEach(() => {
  bodies.length = 0;
  needFull = [];
  forgetSynced();
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    bodies.push(body);
    return new Response(JSON.stringify(body.op === "patch" ? { ok: true, need_full: needFull } : { ok: true }), { status: 200 });
  });
});

const chat = (texts: string[]): ChatConversation =>
  ({
    id: "c1",
    title: "T",
    updatedAt: texts.length,
    messages: texts.map((t, i) => ({ id: `m${i}`, role: i % 2 ? "agent" : "user", text: t, createdAt: i })),
  }) as unknown as ChatConversation;

describe("pushChats", () => {
  it("sends a new chat in full, then only changed messages", async () => {
    await pushChats("u1", [chat(["hi", "hello"])]);
    expect(bodies[0].op).toBe("push");

    await pushChats("u1", [chat(["hi", "hello", "more"])]);
    const patch = bodies[1] as { op: string; chats: { order: string[]; messages: { id: string }[] }[] };
    expect(patch.op).toBe("patch");
    expect(patch.chats[0].order).toEqual(["m0", "m1", "m2"]);
    expect(patch.chats[0].messages.map((m) => m.id)).toEqual(["m2"]);
  });

  it("falls back to a full push when the server can't rebuild the chat", async () => {
    await pushChats("u1", [chat(["a"])]);
    needFull = ["c1"];
    await pushChats("u1", [chat(["a", "b"])]);
    expect(bodies.map((b) => b.op)).toEqual(["push", "patch", "push"]);
  });
});
