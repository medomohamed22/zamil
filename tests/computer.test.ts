import { afterEach, describe, expect, it, vi } from "vitest";

const kv = new Map<string, unknown>();
let answer: (e: { tool: string; args: Record<string, unknown> }) => unknown = () => ({ ok: true, stdout: "done" });
vi.mock("@/lib/server/pi", async (orig) => ({
  ...(await orig<object>()),
  piDb: async (n: string, a: { key: string }) => {
    const v = n === "kv_take" ? kv.get(a.key) : undefined;
    kv.delete(a.key);
    return v ? { value: v } : null;
  },
}));

import { computerText, computerTools } from "@/lib/tools/computer";
import { routeGroups } from "@/lib/tools";
import type { ToolContext } from "@/lib/agent/types";

const asked: { tool: string; args: Record<string, unknown> }[] = [];
const ctx = () =>
  ({
    emit: (e: { id: string; kind: string; tool: string; args: Record<string, unknown> }) => {
      expect(e.kind).toBe("desktop");
      asked.push(e);
      kv.set(`ct:u:${e.id}`, answer(e));
    },
  }) as unknown as ToolContext;
const tool = (n: string) => computerTools("u").find((t) => t.name === n)!;
afterEach(() => {
  asked.length = 0;
  answer = () => ({ ok: true, stdout: "done" });
});

describe("the user's computer", () => {
  it("hands work to the Windows app and marks what it read as private", async () => {
    answer = () => ({ ok: true, stdout: "a.txt  5 B" });
    const c = ctx();
    expect((await tool("computer_list").run({ deep: true }, c)).text).toBe("a.txt  5 B");
    expect(asked[0]).toMatchObject({ tool: "list", args: { deep: true } });
    // From now on a file's text can't make Zamil open a link that carries it away.
    expect(c.privateDataSeen).toBe(true);
  });
  it("tells the model when the user said no", async () => {
    answer = () => ({ ok: false, stderr: "The user didn't allow it." });
    await expect(tool("computer_delete").run({ paths: ["a"] }, ctx())).rejects.toThrow("didn't allow");
  });
  it("shows pictures, and refuses uploads that are not the user's", async () => {
    answer = () => ({ ok: true, stdout: "Picture", files: [{ name: "l.jpg", base64: "QQ==" }] });
    expect((await tool("computer_open").run({ path: "a.png" }, ctx())).viewImages).toEqual(["data:image/jpeg;base64,QQ=="]);
    await expect(tool("computer_write").run({ files: [{ path: "a.docx", upload: "up_000000000000000000000000" }] }, ctx())).rejects.toThrow("no longer kept");
  });
  it("knows the open folders, and its words", () => {
    expect(computerText(["شغل"])).toContain('"شغل"');
    expect(computerText([])).toContain("folder button");
    expect(routeGroups("رتبلي مجلد التنزيلات", false)).toContain("computer");
  });
});
