import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@/lib/agent/types";

const ran: string[] = [];
const written: { path: string; content: unknown }[] = [];
const disk = new Map<string, Buffer>();
let exitCode = 0;
let out = "ok";
let zip = new Uint8Array([1, 2, 3]);
const box = {
  writeFiles: async (f: { path: string; content: unknown }[]) => void written.push(...f),
  readFileToBuffer: async ({ path }: { path: string }) => disk.get(path) ?? null,
};
vi.mock("@/lib/server/workshop", () => ({ WORK: "/work", openWorkshop: async () => ({ box, fresh: false }), runInWorkshop: async (_: unknown, s: string) => (ran.push(s), { code: exitCode, out }) }));
vi.mock("@/lib/server/safeUrl", async (real) => ({ ...(await real<object>()), safeFetch: async (url: string) => ({ url, contentType: "application/zip", bytes: zip }) }));
vi.mock("@/lib/server/media", async (real) => ({ ...(await real<object>()), storeMedia: async (i: { id: string }) => ({ url: `https://files.test/${i.id}`, bytes: 1, expiresAt: "" }) }));

beforeEach(() => {
  ran.length = written.length = 0;
  disk.clear();
  exitCode = 0;
  out = "ok";
  vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "beta");
});
afterEach(() => vi.unstubAllEnvs());

async function tool(files = new Map<string, string>()) {
  const { workshopTool } = await import("@/lib/tools/workshop");
  const ctx = { emit: () => undefined, imageRefs: new Map([["img_a", "https://files.test/a.png"]]), siteUrls: new Set(["https://cdn.site.test/cert.zip"]) } as unknown as ToolContext;
  const t = workshopTool({ uid: "u", chat: "c", files, later: () => undefined });
  return (a: Record<string, unknown>) => t.run(a, ctx);
}

describe("changing words on a design", () => {
  it("goes open, change, give, with everything the user typed kept away from the shell", async () => {
    const { designTextTool } = await import("@/lib/tools/workshop");
    const ctx = { emit: () => undefined, imageRefs: new Map(), siteUrls: new Set(["https://cdn.site.test/cert.zip"]) } as unknown as ToolContext;
    const t = designTextTool({ uid: "u", chat: "c", files: new Map(), later: () => undefined });
    out = "";
    zip = new TextEncoder().encode("PK\u0003\u0004zip");
    const file = "https://cdn.site.test/cert.zip";
    await t.run({ file }, ctx);
    expect(written[0].path).toMatch(/^\/work\/design_[0-9a-f]{10}\/source\.zip$/);
    expect(ran.at(-1)).toContain("design info source.zip");
    await t.run({ file, changes: [{ line: 4, was: "O'Neil", now: "M'$(id)" }, { line: 6, was: "x", now: "" }], name: "شهادة", paper: "A4; id" }, ctx);
    expect(ran.at(-1)).toContain(`--set '4=M'\\''$(id)' --old '4=O'\\''Neil' --drop 6`);
    expect(ran.at(-1)).toContain("-o 'شهادة.pdf' -o 'شهادة.png' --print A4 &&");
    expect(ran.at(-1)).not.toContain("; id");
    await expect(t.run({ file, give: true }, ctx)).rejects.toThrow("no finished result yet");
    disk.set(`${written[0].path.split("/")[2]}/design.pdf`, Buffer.from("%PDF"));
    const both = await t.run({ file, changes: [{ line: 4, was: "a", now: "b" }], give: true }, ctx);
    expect(both.files).toHaveLength(1);
    expect(both.text).toContain("The user has it now");
    exitCode = 1;
    const bad = await t.run({ file, give: true, changes: [{ line: 4, was: "a", now: "b" }] }, ctx);
    expect(bad.text).toContain("Nothing was saved");
    expect(bad.files).toBeUndefined();
  });
});

describe("the plan when the answer ends", () => {
  const plan = [{ content: "a", status: "completed" as const }, { content: "b", status: "in_progress" as const }, { content: "c", status: "pending" as const }];
  it("is ticked only when the work came to its end, and never keeps spinning", async () => {
    const { settlePlan } = await import("@/lib/agent/plan");
    const st = (e: Parameters<typeof settlePlan>[1]) => settlePlan(plan, e)!.map((t) => t.status);
    expect(st({ finished: true, waiting: false, lastToolOk: true })).toEqual(["completed", "completed", "completed"]);
    for (const e of [{ finished: true, waiting: true, lastToolOk: true }, { finished: false, waiting: false, lastToolOk: true }, { finished: true, waiting: false, lastToolOk: false }]) expect(st(e)).toEqual(["completed", "pending", "pending"]);
    expect(settlePlan(undefined, { finished: true, waiting: false, lastToolOk: true })).toBeUndefined();
  });
});

describe("the workshop", () => {
  it("brings in only what belongs to this chat or came from a connected site", async () => {
    const run = await tool(new Map([["file_abc123", "https://files.test/b.pdf"]]));
    await run({ files: [{ from: "https://cdn.site.test/cert.zip", name: "cert.zip" }, { from: "img_a", name: "a.png" }, { from: "file_abc123", name: "b.pdf" }], run: "ls" });
    expect(written.map((f) => f.path)).toEqual(["/work/cert.zip", "/work/a.png", "/work/b.pdf"]);
    await expect(run({ files: [{ from: "https://evil.test/x", name: "x" }], run: "ls" })).rejects.toThrow("Only addresses that a connected site gave");
    await expect(run({ files: [{ from: "file_other1", name: "x" }], run: "ls" })).rejects.toThrow("Known here: img_a, file_abc123");
  });
  it("keeps file names inside its folder", async () => {
    const { inWork } = await import("@/lib/tools/workshop");
    expect(["cert.zip", "out/a b.pdf", "/work/شهادة.pdf"].map(inWork)).toEqual(["cert.zip", "out/a b.pdf", "شهادة.pdf"]);
    expect(["../x", "/etc/passwd", ".design.py", "a/../../b", "a$(x)", "a`b`", "", null].map(inWork)).toEqual(Array(8).fill(null));
  });
  it("gives finished files by id, and nothing when the work failed", async () => {
    disk.set("cert.pdf", Buffer.from("%PDF-1"));
    const files = new Map<string, string>();
    const run = await tool(files);
    const r = await run({ run: "design export a -o cert.pdf", give: ["cert.pdf", "missing.pdf"] });
    expect(r.files).toMatchObject([{ name: "cert.pdf", mime: "application/pdf", base64: "" }]);
    expect(r.files![0].url).toBe(files.get(r.files![0].id!));
    expect(r.text).toContain("There is no file missing.pdf");
    exitCode = 1;
    const bad = await run({ run: "x", give: ["cert.pdf"] });
    expect(bad.files).toBeUndefined();
    expect(bad.text).toContain("Exit code 1");
  });
  it("is chosen for certificates and print, and explained in the test edition only", async () => {
    const { routeGroups } = await import("@/lib/tools");
    for (const q of ["عدل الاسم في الشهادة", "خليها PDF للطباعة", "open this .ai file", "a certificate template"]) expect(routeGroups(q, false), q).toContain("workshop");
    expect(routeGroups("غير كلمة SIGNATURE خليها المدير", true)).toContain("workshop");
    expect(routeGroups("ازيك", false)).not.toContain("workshop");
  });
  it("earlier files can be named again by id, from our own storage only", async () => {
    vi.stubEnv("ZAMIL_MEDIA_FUNCTION_URL", "https://p.supabase.co/functions/v1/zamil-beta-media");
    const { parseFileRefs } = await import("@/lib/agent/request");
    const ok = "https://p.supabase.co/storage/v1/object/sign/zamil-beta-media/files/x.pdf?token=1";
    expect([...parseFileRefs([{ id: "file_abc123", url: ok }, { id: "file_abc124", url: "https://evil.test/x" }, { id: "nope", url: ok }, null])]).toEqual([["file_abc123", ok]]);
  });
});
