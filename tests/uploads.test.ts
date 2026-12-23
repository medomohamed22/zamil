import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatTurn } from "@/lib/agent/types";

const kv = new Map<string, unknown>();
const removed: string[] = [];
let toClaude = 0;
vi.mock("@/lib/server/pi", async (orig) => ({
  ...(await orig<object>()),
  piDb: async (action: string, a: { key: string; value: unknown }) => (action === "kv_put" ? void kv.set(a.key, structuredClone(a.value)) : { value: kv.get(a.key) }),
}));
vi.mock("@/lib/claude/client", async (orig) => ({ ...(await orig<object>()), uploadToClaude: async () => (toClaude++, "file_1") }));
vi.mock("@/lib/server/readPages", async (orig) => ({
  ...(await orig<object>()),
  readAllowance: async (_u: string, n: number) => ({ ok: true, pages: n }),
  readScannedPdf: async () => ({ text: "--- page 1 ---\nكفتة مشوية | 265 ج", info: "scanned PDF, 2 pages" }),
}));
import { buildClaudeRequest } from "@/lib/claude/client";
import { messagesForApi } from "@/lib/client/chatState";
import { extractFile } from "@/lib/extract";
import { toMetaMessages } from "@/lib/meta/client";
import { normalizeTurns } from "@/lib/agent/request";
import { taskTurns, uploadsIn } from "@/lib/server/tasks";
import { attachUploads, openUpload, originalOf, startUpload } from "@/lib/server/uploads";

const menu = readFileSync("tests/fixtures/scanned-menu.pdf");
const meter = { add: () => {} };
let bytes: Uint8Array = menu;
beforeEach(() => {
  kv.clear();
  removed.length = 0;
  toClaude = 0;
  bytes = menu;
  vi.stubEnv("ANTHROPIC_API_KEY", "k");
  vi.stubEnv("ZAMIL_MEDIA_FUNCTION_URL", "https://db.test/functions/v1/zamil-media");
  vi.stubGlobal("fetch", async (u: string, o?: { body?: string }) => {
    if (u.includes("/zamil-upload?action=remove")) removed.push(JSON.parse(o!.body!).id);
    return u.includes("/zamil-upload?") ? new Response(JSON.stringify({ url: "https://db.test/obj" })) : new Response(new Uint8Array(bytes));
  });
});
const ask = (id: string, text = "اختارلي وجبة"): ChatTurn[] => [{ role: "user", content: [{ type: "text", text }, { type: "upload", id, name: "menu.pdf" }] }];

describe("uploaded files", () => {
  it("are shown to Claude as the file itself, and the original is kept a day for editing", async () => {
    const { id } = await startUpload("u1", { name: "menu.pdf", mime: "application/pdf", size: 9 });
    const r = await openUpload("u1", id, meter);
    expect(r).toMatchObject({ state: "ready", fileId: "file_1", pages: 2 });
    expect(r!.text).toContain("265");
    expect(removed).toEqual([]);
    expect((await originalOf("u1", id))?.name).toBe("menu.pdf");
    expect(await originalOf("someone-else", id)).toBeNull();
    const turns = await attachUploads(ask(id), { uid: "u1", see: true, question: "x", meter });
    const req = JSON.stringify(buildClaudeRequest({ model: "claude-haiku-5-5", messages: [{ role: "system", content: "s" }, ...(turns as { role: "user"; content: never }[])] }).messages);
    expect(req).toContain('"source":{"type":"file","file_id":"file_1"}');
    // A model that can't open files gets the words.
    expect(JSON.stringify(toMetaMessages(turns as never))).toContain("كفتة مشوية");
    expect(toClaude).toBe(1);
  });
  it("don't need to be read before the message is sent", async () => {
    const { id } = await startUpload("u1", { name: "menu.pdf", mime: "application/pdf", size: 9 });
    const [t] = await attachUploads(ask(id), { uid: "u1", see: true, question: "x", meter });
    expect((t.content as { type: string }[])[0].type).toBe("document");
  });
  it("belong to one account", async () => {
    const { id } = await startUpload("u1", { name: "menu.pdf", mime: "application/pdf", size: 9 });
    expect(await openUpload("u2", id, meter)).toBeNull();
    const [t] = await attachUploads(ask(id), { uid: "u2", see: true, question: "x", meter });
    expect(JSON.stringify(t)).toContain("could not be opened");
  });
  it("travel as text when the model can't see them, without saying it twice", async () => {
    const { id } = await startUpload("u1", { name: "menu.pdf", mime: "application/pdf", size: 9 });
    await openUpload("u1", id, meter);
    const [t] = await attachUploads(ask(id), { uid: "u1", see: false, question: "كفتة", meter });
    expect(JSON.stringify(t)).toContain("كفتة مشوية");
    const withText = ask(id, `س\n\n<document name="menu.pdf" file="${id}">\nنص المنيو\n</document>`);
    const [see] = await attachUploads(withText, { uid: "u1", see: true, question: "x", meter });
    const words = (see.content as { type: string; text?: string }[]).filter((p) => p.type === "text").map((p) => p.text).join();
    expect(words).toBe(`[file id of "menu.pdf": ${id}],س`);
    const [plain] = await attachUploads(withText, { uid: "u1", see: false, question: "x", meter });
    expect(JSON.stringify(plain).match(/نص المنيو/g)).toHaveLength(1);
  });
  it("go from the chat to the server by id, and stay out of old messages", () => {
    const file = `up_${"a".repeat(24)}`;
    const m = (i: number, a?: object) => ({ id: `m${i}`, role: "user" as const, text: `س${i}`, createdAt: i, ...(a ? { attachments: [{ id: "x", name: "a.pdf", mime: "application/pdf", size: 5, file, ...a }] } : {}) });
    const now = normalizeTurns(messagesForApi([m(1, {})]));
    expect(now[0].content).toContainEqual({ type: "upload", id: file, name: "a.pdf" });
    expect(uploadsIn(now)).toEqual([{ id: file, name: "a.pdf" }]);
    const later = messagesForApi([m(1, { text: "النص" }), m(2), m(3), m(4)]);
    expect(JSON.stringify(later)).toContain("النص");
    expect(JSON.stringify(later)).not.toContain('"upload"');
    expect(JSON.stringify(taskTurns({ prompt: "p", files: [{ id: file, name: "a.pdf" }] }, "t"))).toContain('"upload"');
  });
  it("include PowerPoint", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide10.xml", "<a:p><a:t>أخيرة</a:t></a:p>").file("ppt/slides/slide2.xml", "<a:p><a:t>مبيعات </a:t><a:t>&amp; أرباح</a:t></a:p>");
    const r = await extractFile(await zip.generateAsync({ type: "uint8array" }), "عرض.pptx", "");
    expect(r.text).toBe("--- slide 1 ---\nمبيعات & أرباح\n\n--- slide 2 ---\nأخيرة");
  });
});
