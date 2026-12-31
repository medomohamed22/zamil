import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@/lib/agent/types";

const ran: string[] = [];
const written: { path: string; content: unknown }[] = [];
const disk = new Map<string, Buffer>();
let exitCode = 0;
let out = "ok";
let reply: ((s: string) => string) | null = null;
let zip = new Uint8Array([1, 2, 3]);
const box = {
  writeFiles: async (f: { path: string; content: unknown }[]) => void written.push(...f),
  readFileToBuffer: async ({ path }: { path: string }) => disk.get(path) ?? null,
};
vi.mock("@/lib/server/workshop", () => ({ WORK: "/work", openWorkshop: async () => ({ box, fresh: false }), runInWorkshop: async (_: unknown, s: string) => (ran.push(s), { code: exitCode, out: reply ? reply(s) : out }) }));
vi.mock("@/lib/server/safeUrl", async (real) => ({ ...(await real<object>()), safeFetch: async (url: string) => ({ url, contentType: "application/zip", bytes: zip }) }));
const kv = new Map<string, unknown>();
vi.mock("@/lib/server/pi", async (real) => ({ ...(await real<object>()), piDb: async (a: string, b: { key: string; value?: unknown }) => (a === "kv_put" ? void kv.set(b.key, b.value) : a === "kv_get" ? { value: kv.get(b.key) } : null) }));
vi.mock("@/lib/server/media", async (real) => ({ ...(await real<object>()), storeMedia: async (i: { id: string }) => ({ url: `https://files.test/${i.id}`, bytes: 1, expiresAt: "" }) }));

beforeEach(() => {
  ran.length = written.length = 0;
  disk.clear();
  exitCode = 0;
  out = "ok";
  reply = null;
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
    const { changeDesignTool } = await import("@/lib/tools/workshop");
    const ctx = { emit: () => undefined, imageRefs: new Map(), siteUrls: new Set(["https://cdn.site.test/cert.zip"]) } as unknown as ToolContext;
    const t = changeDesignTool({ uid: "u", chat: "c", files: new Map(), later: () => undefined });
    out = "";
    reply = (s) => (s.includes("design open") ? "FILE source_files/a.eps" : "");
    zip = new TextEncoder().encode("PK\u0003\u0004zip");
    const file = "https://cdn.site.test/cert.zip";
    await t.run({ file }, ctx);
    expect(written[0].path).toMatch(/^\/work\/design_[0-9a-f]{10}\/source\.zip$/);
    expect(ran.at(-1)).toContain("design info 'source_files/a.eps'");
    await t.run({ file, changes: [{ n: 4, was: "O'Neil", now: "M'$(id)", color: "#aa0000" }, { n: 6, hide: true }], name: "شهادة", paper: "A4; id" }, ctx);
    expect(ran.at(-1)).toContain(`--set '4=M'\\''$(id)' --old '4=O'\\''Neil' --tint '4=#aa0000'`);
    expect(ran.at(-1)).toContain("--drop 6");
    expect(ran.at(-1)).toContain("-o 'شهادة.pdf' --print A4 &&");
    expect(ran.at(-1)).not.toContain("; id");
    const same = await t.run({ file, give: true }, ctx);
    expect(ran.some((x) => x.includes("design export 'source_files/a.eps' --size keep"))).toBe(true);
    expect(same.text).toContain("ORIGINAL design, only converted");
    await expect(t.run({ file, changes: [{ n: 4 }] }, ctx)).rejects.toThrow("Say what to do with line 4");
    await expect(t.run({ file, changes: [{ n: 4, was: "a", now: "b", color: "red" }] }, ctx)).rejects.toThrow("not a colour");
    const dir = written[0].path.split("/")[2];
    disk.set(`${dir}/design.pdf`, Buffer.from("%PDF"));
    reply = (s) => (s.startsWith("cat") && s.includes("made.txt") ? "design.pdf" : s.includes("source.txt") ? "FILE source_files/a.eps" : "");
    const both = await t.run({ file, changes: [{ n: 4, was: "a", now: "b" }], give: true }, ctx);
    expect(both.files).toHaveLength(1);
    expect(both.text).toContain("The user has it now");
    exitCode = 1;
    const bad = await t.run({ file, give: true, changes: [{ n: 4, was: "a", now: "b" }] }, ctx);
    expect(bad.text).toContain("Nothing was saved");
    expect(bad.files).toBeUndefined();
  });
  it("edits photoshop files by layer, with the changes in a file and not in the command", async () => {
    const { changeDesignTool } = await import("@/lib/tools/workshop");
    const ctx = { emit: () => undefined, imageRefs: new Map([["img_a", "data:image/png;base64,iVBORw0KGgo="]]), siteUrls: new Set(["https://cdn.site.test/cert.zip"]) } as unknown as ToolContext;
    const t = changeDesignTool({ uid: "u", chat: "c", files: new Map(), later: () => undefined });
    reply = (s) => (s.includes("design open") ? "FILE a_files/x.psd" : "");
    zip = new TextEncoder().encode("PK\u0003\u0004zip");
    await t.run({ file: "https://cdn.site.test/cert.zip", changes: [{ n: 7, was: "A", now: "$(id)" }, { n: 3, hide: true }, { n: 9, image: "img_a" }, { n: 2, move: [5, 900] }] }, ctx);
    const ops = JSON.parse(String(written.find((w) => w.path.endsWith("ops.json"))!.content));
    expect(ops).toEqual([{ n: 7, now: "$(id)", was: "A" }, { n: 3, hide: true }, { n: 9, image: expect.stringMatching(/put2\.png$/) }, { n: 2, move: [5, 100] }]);
    expect(ran.at(-1)).toContain("psd edit 'a_files/x.psd' --ops ops.json --name 'design'");
    expect(ran.at(-1)).not.toContain("$(id)");
  });
  it("makes a design from fields, and never says done without files", async () => {
    const { makeDesignTool, printReadyTool } = await import("@/lib/tools/workshop");
    const ctx = { emit: () => undefined, imageRefs: new Map(), siteUrls: new Set() } as unknown as ToolContext;
    const o = { uid: "u", chat: "c", files: new Map([["file_abc123", "https://files.test/b.pdf"]]), later: () => undefined };
    const t = makeDesignTool(o);
    reply = () => "";
    await expect(t.run({ give: true }, ctx)).rejects.toThrow("no design of yours open");
    reply = (s) => (s.includes("make build") ? '{"saved": [], "layers": ["title"]}' : "");
    const r = await t.run({ template: "poster", fields: { title: "'; id" }, formats: ["psd", "exe"], name: "a'b" }, ctx);
    expect(JSON.parse(String(written.at(-1)!.content))).toMatchObject({ template: "poster", style: 1, fields: { title: "'; id" } });
    expect(ran.at(-1)).toContain(`--name 'design' --formats png,psd`);
    expect(r.text).toContain("THE USER HAS NOTHING YET");
    // "Make it green" later: only what changes is sent, the rest is remembered.
    await t.run({ colors: { main: "#0a5c36" }, adjust: [{ id: "title", size: 50 }] }, ctx);
    expect(JSON.parse(String(written.at(-1)!.content))).toMatchObject({ template: "poster", fields: { title: "'; id" }, colors: { main: "#0a5c36" }, adjust: [{ id: "title", size: 50 }] });
    expect(ran.at(-1)).toContain("--formats png,psd");
    // The template named again, without words: the same design is handed over, not an empty one made.
    disk.set("new_design/design.pdf", Buffer.from("%PDF"));
    reply = (s) => (s.startsWith("cat") ? "design.pdf" : "");
    const same = await t.run({ template: "poster", give: true }, ctx);
    expect(same.files).toHaveLength(1);
    expect(same.owed).toBeNull();
    reply = (s) => (s.includes("make build") ? '{"saved": [], "layers": ["title"]}' : "");
    expect((await t.run({ adjust: [{ id: "title", size: 51 }] }, ctx)).owed).toContain("never handed over");
    zip = new TextEncoder().encode("%PDF-1.7");
    await expect(printReadyTool(o).run({ file: "file_abc123", width: 9, height: 5 }, ctx)).rejects.toThrow("final size in mm");
    await printReadyTool(o).run({ file: "file_abc123", width: 90, height: 50, marks: true }, ctx);
    expect(ran.find((x) => x.includes("make press"))).toContain("make press source.pdf --size 90x50 --bleed 3 --marks -o 'print.pdf'");
  });
  it("design files are attached by id, in the test edition only", async () => {
    const { isDesignFile, designNote } = await import("@/lib/designFile");
    expect(["a.psd", "A.AI", "x.eps", "l.svg", "t.zip"].every(isDesignFile)).toBe(true);
    expect(["a.pdf", "a.png", "psd"].some(isDesignFile)).toBe(false);
    expect(designNote('a"]x.psd', "up_1")).toContain('[Design file "a  x.psd" = up_1:');
    const { routeGroups } = await import("@/lib/tools");
    for (const q of ["غير الاسم [Design file \"a.psd\" = up_1: open]", "صممي كارت شخصي", "اعملي بوستر", "make an invoice", "منشور انستجرام لمقهى النيل: قهوة طازة"]) expect(routeGroups(q, false), q).toContain("workshop");
    vi.stubEnv("NEXT_PUBLIC_ZAMIL_EDITION", "");
    expect(isDesignFile("a.psd")).toBe(false);
  });
});

describe("words on a finished picture", () => {
  it("are told apart from changes to what a photo shows", async () => {
    const { changesWords } = await import("@/lib/agent/words");
    for (const p of ['Remove the large script name "Amalia Steven" and fill the area', "Replace the text at the top", "غير الاسم إلى منى"]) expect(changesWords(p), p).toBe(true);
    const { noFileLinks } = await import("@/lib/agent/words");
    expect(noFileLinks("الملف [كارت](card-print.pdf) و[موقع](https://a.test/x.pdf)")).toBe("الملف كارت و[موقع](https://a.test/x.pdf)");
    for (const p of ["Remove the car behind the woman", "Make the background blue", "Add snow"]) expect(changesWords(p), p).toBe(false);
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

describe("editing a photo and drawing with AI are two different things", () => {
  it("knows when no image model may touch the picture", async () => {
    const { forbidsDrawing, editingDoes } = await import("@/lib/agent/words");
    for (const q of ["عيزك تحرك الاكلرك ده يمين شويه وتخليه وره الموبيل بي استخدام ادوات تعديل بس بدون توليد صورة من الاول", "حركه بي استخدام ادوات تعديل بس", "من غير ما تولد صورة", "move it, without generating", "use editing tools only"]) expect(forbidsDrawing(q), q).toBe(true);
    for (const q of ["حرك الموبايل يمين", "ولد صورة قطة", "اعمل صورة بحر", "make a picture of a cat", "عدل الصورة"]) expect(forbidsDrawing(q), q).toBe(false);
    for (const p of ["Move the poster stand to the right so it is behind the phone", "Remove the car", "Make the background white", "Change the shirt color to red"]) expect(editingDoes(p), p).toBe(true);
    for (const p of ["Add a red hat on the man", "Turn it into a watercolor painting", "Make it look like winter with snow"]) expect(editingDoes(p), p).toBe(false);
  });
  it("works on the photo from the phone, not on the small copy, and passes its job as a file", async () => {
    const { editPhotoTool } = await import("@/lib/tools/workshop");
    const png = Buffer.from("89504e470d0a1a0a00000000", "hex");
    zip = new Uint8Array(png);
    const ctx = { emit: () => undefined, imageRefs: new Map([["upload_a", "https://files.test/small.jpg"], ["upload_b", "https://files.test/marked.png"]]), siteUrls: new Set() } as unknown as ToolContext;
    const t = editPhotoTool({ uid: "u", chat: "c", files: new Map(), later: () => undefined });
    reply = (s) => (s.includes("photo look") ? '{"marks": ["A = box [60, 20, 80, 70]"]}' : s.includes("photo edit") ? '{"saved": ["photo.jpg"]}' : "");
    const seen = await t.run({ file: "upload_a", marked: "upload_b" }, ctx);
    expect(ran.at(-1)).toContain("photo look source.png --marked marked.png");
    expect(seen.text).toContain("A = box");
    expect(seen.owed).toBeUndefined();
    const r = await t.run({ file: "upload_a", objects: [{ name: "poster; rm", box: [60, 20, 80, 70] }, { name: "phone", box: [80, 40, 90, 80] }], changes: [{ do: "move", what: "poster; rm", right: 6, behind: ["phone"] }, { do: "adjust", saturation: 10 }], name: "$(id)" }, ctx);
    const job = JSON.parse(String(written.find((w) => w.path.endsWith("job.json"))!.content));
    expect(Object.keys(job.objects)).toEqual(["poster; rm", "phone"]);
    expect(job.changes).toEqual([{ do: "move", what: "poster; rm", right: 6, behind: ["phone"] }, { do: "adjust", color: 10 }]);
    expect(ran.at(-1)).toBe(`cd ${written[0].path.split("/")[2]} && : > made.txt && photo edit source.png job.json --name 'photo'`);
    expect(r.owed).toContain("never handed over");
  });
  it("starts a follow-up from the original, not from its own result", async () => {
    const { editPhotoTool } = await import("@/lib/tools/workshop");
    zip = new Uint8Array(Buffer.from("89504e470d0a1a0a00000000", "hex"));
    const o = { uid: "u", chat: "follow", files: new Map<string, string>(), later: () => undefined };
    const { createHash } = await import("node:crypto");
    const key = `ph:${createHash("sha256").update("u:follow:img_aaaaaaaaaaaa").digest("hex").slice(0, 40)}`;
    kv.set(key, { from: "upload_a", objects: [{ name: "poster", box: [1, 2, 3, 4] }], changes: [{ do: "move", what: "poster", right: 5 }] });
    const refs = new Map([["upload_a", "https://files.test/a.png"], ["img_aaaaaaaaaaaa", "https://files.test/b.png"]]);
    const ctx = { emit: () => undefined, imageRefs: refs, siteUrls: new Set() } as unknown as ToolContext;
    await expect(editPhotoTool(o).run({ file: "img_aaaaaaaaaaaa" }, ctx)).rejects.toThrow(/start from its original.*"right":5.*upload_a/);
    // The original is gone: then the result is all there is.
    refs.delete("upload_a");
    reply = () => "{}";
    await editPhotoTool(o).run({ file: "img_aaaaaaaaaaaa" }, ctx);
    expect(ran.at(-1)).toContain("photo look");
  });
  it("puts only the AI-drawn part on the original, and says so when the whole picture is new", async () => {
    const { editOnOriginal } = await import("@/lib/tools/workshop");
    zip = new Uint8Array(Buffer.from("89504e470d0a1a0a00000000", "hex"));
    const image = { id: "img_aaaaaaaaaaaa", url: "https://files.test/new.png", mime: "image/png", width: 1216, height: 832, prompt: "hat" };
    const base = { name: "edit_image", description: "", parameters: { type: "object", properties: { image_ids: {}, prompt: {} } }, run: async (a: Record<string, unknown>) => (expect(a).not.toHaveProperty("area"), { text: "Edited into 1", images: [image] }) };
    const t = editOnOriginal(base, { uid: "u", chat: "c", files: new Map(), later: () => undefined });
    const ctx = { emit: () => undefined, imageRefs: new Map([["upload_a", "https://files.test/a.png"]]), siteUrls: new Set() } as unknown as ToolContext;
    reply = () => '{"whole": true, "why": "the change covers 90% of the photo"}';
    const all = await t.run({ image_ids: ["upload_a"], prompt: "add a hat", area: [10, 10, 40, 40] }, ctx);
    expect(ran.at(-1)).toContain("--area 10,10,40,40");
    expect(all.text).toContain("WHOLE picture was drawn again");
    expect((await t.run({ image_ids: ["upload_a"], prompt: "as a cartoon", whole: true }, ctx)).drawn).toBe("all");
    const { sayDrawn } = await import("@/lib/agent/words");
    const said = sayDrawn("تم، ضفت نضارة للراجل، والباقي زي ما هو.", "all");
    expect(said).not.toContain("زي ما هو");
    expect(said).toContain("رُسمت من جديد");
    expect(sayDrawn("Added a hat.", "part")).toContain("rest is your original");
    expect(sayDrawn("Done.", null)).toBe("Done.");
    expect(sayDrawn("تم.\n\n<<suggest: أ | ب>>", "all").endsWith("<<suggest: أ | ب>>")).toBe(true);
    expect(sayDrawn("النضارة مرسومة بالذكاء الاصطناعي.", "part")).toBe("النضارة مرسومة بالذكاء الاصطناعي.");
  });
});
