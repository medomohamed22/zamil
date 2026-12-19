import { describe, expect, it } from "vitest";
import { parseOps, worthChecking } from "@/lib/agent/memoryExtract";
import { applyMemoryOps, memoriesFor } from "@/lib/client/memory";
import { parseMemories } from "@/lib/agent/request";
import { buildSystemPrompt } from "@/lib/agent/prompt";
import type { MemoryItem } from "@/lib/agent/types";

const mem = (id: string, text: string, extra: Partial<MemoryItem> = {}): MemoryItem => ({ id, text, ...extra });

describe("automatic memory", () => {
  it("only checks messages with a personal cue", () => {
    expect(worthChecking("انا مهندس برمجيات في القاهرة")).toBe(true);
    expect(worthChecking("I prefer short answers please")).toBe(true);
    expect(worthChecking("ترجم الجملة دي")).toBe(false);
    expect(worthChecking("hi")).toBe(false);
  });

  it("validates model output and drops unsafe or unknown changes", () => {
    const existing = [mem("m_aaaa1", "User lives in Cairo")];
    const ops = parseOps(
      'Sure: {"add":[{"text":"User is a doctor","kind":"profile","scope":"project"},{"text":"password is 1234","kind":"other"}],' +
        '"update":[{"id":"m_aaaa1","text":"User lives in Alexandria"},{"id":"m_nope","text":"x y z w"}],"remove":["m_zzz"]}',
      existing,
      false,
    );
    expect(ops.add).toEqual([{ text: "User is a doctor", kind: "profile", scope: "user" }]);
    expect(ops.update).toHaveLength(1);
    expect(ops.remove).toEqual([]);
    expect(parseOps("no json here", existing, false)).toEqual({ add: [], update: [], remove: [] });
  });

  it("applies changes, scopes project memories and keeps user-saved ones when full", () => {
    const start = [mem("m_user1", "User is Ahmed", { source: "user" })];
    const { memories, notes } = applyMemoryOps(
      start,
      { add: [{ text: "Project targets students", kind: "project", scope: "project" }], update: [], remove: [] },
      "prj_1",
    );
    expect(memories[1].projectId).toBe("prj_1");
    expect(notes[0].action).toBe("saved");
    expect(memoriesFor(memories, "prj_2").map((m) => m.id)).toEqual(["m_user1"]);
    expect(memoriesFor(memories, "prj_1")).toHaveLength(2);

    const full = Array.from({ length: 50 }, (_, i) => mem(`m_u${i}xx`, `fact ${i}`, { source: "user" }));
    const r = applyMemoryOps(full, { add: [{ text: "new fact", kind: "other", scope: "user" }], update: [], remove: [] });
    expect(r.memories).toHaveLength(50);
    expect(r.notes).toHaveLength(0);
  });

  it("keeps kind and project on the server and groups them in the prompt", () => {
    const parsed = parseMemories([
      { id: "m_abcd1", text: "User likes tables", kind: "style" },
      { id: "m_abcd2", text: "Launch is in March", kind: "project", projectId: "prj_1" },
      { id: "m_abcd3", text: "x", kind: "weird" },
    ]);
    expect(parsed[0].kind).toBe("style");
    expect(parsed[1].projectId).toBe("prj_1");
    expect(parsed[2].kind).toBeUndefined();
    const prompt = buildSystemPrompt([{ name: "memory_save" } as never], [], new Date(), parsed);
    expect(prompt).toContain("## About the user");
    expect(prompt).toContain("## This project");
  });
});
