import { afterEach, describe, expect, it, vi } from "vitest";

const kv = new Map<string, unknown>();
let answer: (e: { id: string; job: { code?: string } }) => unknown = () => ({ ok: true });
vi.mock("@/lib/server/pi", async (orig) => ({
  ...(await orig<object>()),
  piDb: async (n: string, a: { key: string; value?: unknown }) => {
    if (n === "kv_put") return void kv.set(a.key, a.value);
    if (n === "kv_get") return kv.has(a.key) ? { value: kv.get(a.key) } : null;
    if (n === "kv_take") {
      const v = kv.get(a.key);
      kv.delete(a.key);
      return v ? { value: v } : null;
    }
    return null;
  },
}));

import { previewPage } from "@/lib/projectFile";
import { codeProjectTools, projectProblems } from "@/lib/tools/codeProject";
import { STUDIO_GUIDE } from "@/lib/agent/studioGuide";
import { messagesForApi, storableChats } from "@/lib/client/chatState";
import { filesOf, isMedia, studioId, STUDIO_MIME } from "@/lib/studioFile";
import { routeGroups } from "@/lib/tools";
import { loadStudio, studioTools } from "@/lib/tools/studio";

const ctx = (background = false) =>
  ({
    imageRefs: new Map([["img_a1", "https://x.test/a.webp"], ["img_b2", "https://x.test/b.webp"]]),
    background,
    emit: (e: { type: string; id: string; job: { code?: string } }) => {
      if (e.type === "client_tool") kv.set(`ct:u:${e.id}`, answer(e));
    },
  }) as never;
const tool = (n: string) => studioTools("u").find((t) => t.name === n)!;
const code = 'const config = { size: "1:1", duration: 3 };\nfunction draw(k) { k.bg("#000"); k.text("أهلا"); k.image("img_a1", 0, 0, 10, 10); }';
afterEach(() => {
  kv.clear();
  answer = () => ({ ok: true });
});

describe("Zamil Studio", () => {
  it("shows a scene, lets the model see its frames and keeps it for later edits", async () => {
    answer = () => ({ ok: true, stdout: JSON.stringify({ width: 1080, height: 1080, duration: 3, problems: ['"أهلا" goes 40px outside the picture at 1.0 s'] }), files: [{ name: "f.jpg", base64: "QUJD" }] });
    const r = await tool("create_scene").run({ title: "إعلان", code }, ctx());
    expect(r.viewImages).toEqual(["data:image/jpeg;base64,QUJD"]);
    expect(r.text).toContain("PROBLEMS FOUND");
    const id = studioId(r.files![0])!;
    expect(id).toMatch(/^scn_/);
    // Only the pictures the code uses go along.
    expect((await loadStudio("u", id))!.images).toEqual({ img_a1: "https://x.test/a.webp" });
    expect(await loadStudio("someone", id)).toBeNull();
    const e = await tool("edit_scene").run({ id, edits: [{ find: "أهلا", replace: "مرحبا" }] }, ctx());
    expect((await loadStudio("u", studioId(e.files![0])!))!.code).toContain("مرحبا");
    await expect(tool("edit_scene").run({ id, edits: [{ find: "zz", replace: "" }] }, ctx())).rejects.toThrow("read_scene");
  });
  it("refuses broken code, and what the browser could not draw", async () => {
    await expect(tool("create_scene").run({ title: "x", code: "function draw(k) { k.text( }" }, ctx())).rejects.toThrow("JavaScript error");
    await expect(tool("create_scene").run({ title: "x", code: "const a = 1;" }, ctx())).rejects.toThrow("draw(k)");
    answer = () => ({ ok: false, stderr: "At 1.0 s: foo is not defined (line 2)" });
    await expect(tool("create_scene").run({ title: "x", code }, ctx())).rejects.toThrow("line 2");
    expect([...kv.keys()].some((k) => k.includes("scn_"))).toBe(false);
  });
  it("works without a check where nobody can draw it yet", async () => {
    const r = await tool("create_scene").run({ title: "x", code }, ctx(true));
    expect(r.viewImages).toBeUndefined();
    expect(r.files).toHaveLength(1);
  });
  it("carries a media edit whole, so it can be changed later", async () => {
    const parts = [{ file: "رحلة.mp4", from: 2, to: 8 }, { file: "b.mov" }];
    const r = await tool("edit_media").run({ title: "ريل", parts, size: "9:16", fit: "blur", music: "calm" }, ctx());
    const spec = JSON.parse(r.files![0].spec!) as { tool: string; args: { parts: unknown; size: string } };
    expect(spec).toMatchObject({ tool: "change_media", args: { parts, size: "9:16" } });
    const job = (await loadStudio("u", studioId(r.files![0])!))!;
    expect(filesOf(job)).toEqual(["رحلة.mp4", "b.mov"]);
    // One change later: the rest of the montage stays.
    const c = await tool("change_media").run({ id: studioId(r.files![0])!, set: [{ path: "parts[0].to", value: 5 }], insert: [{ path: "parts[end]", value: { file: "c.mp4" } }] }, ctx());
    expect((await loadStudio("u", studioId(c.files![0])!))!.recipe).toMatchObject({ parts: [{ file: "رحلة.mp4", from: 2, to: 5 }, { file: "b.mov" }, { file: "c.mp4" }], size: "9:16", fit: "blur", music: "calm" });
    await expect(tool("change_media").run({ id: studioId(r.files![0])!, set: [{ path: "music", value: "loud" }] }, ctx())).rejects.toThrow(/no longer be valid/);
    expect(filesOf({ title: "", code: 'const config={media:{c:{file:"a.mp4"},d:{file: \'b.mp3\'}}}' })).toEqual(["a.mp4", "b.mp3"]);
  });
  it("keeps video on the device: the model gets its facts and frames, not the file", () => {
    const attachments = [{ id: "v1", name: "clip.mp4", mime: "video/mp4", size: 9e7, textInfo: "video, 12.0 s, 1080×1920, with sound", dataUrl: "data:image/jpeg;base64,AA" }];
    expect(isMedia(attachments[0])).toBe(true);
    const out = JSON.stringify(messagesForApi([{ id: "1", role: "user", text: "قص أول 3 ثواني", createdAt: 1, attachments }]));
    expect(out).toContain("edit_media");
    expect(out).toContain('clip.mp4');
    expect(out).toContain("data:image/jpeg;base64,AA");
    expect(out).not.toContain("could not be read");
  });
  it("stays in the chat after a reload, without its bytes", () => {
    const f = { name: "x.studio", mime: STUDIO_MIME, base64: "e30=", size: 2, spec: '{"tool":"edit_scene","args":{"id":"scn_0123456789ab"}}' };
    const [c] = storableChats([{ id: "c", title: "", createdAt: 1, updatedAt: 1, messages: [{ id: "1", role: "agent", text: "x", createdAt: 1, files: [f] }] } as never]);
    expect(c.messages[0].files).toEqual([{ ...f, base64: "" }]);
  });
  it("is switched on by the words people use, and explained only then", () => {
    for (const t of ["اعملي فيديو إعلان لمحل قهوة", "عاوز موشن جرافيك", "make a motion intro", "صممي لوجو", "قص الفيديو ده"]) expect(routeGroups(t, false)).toContain("studio");
    expect(routeGroups("ازيك", false)).not.toContain("studio");
    expect(STUDIO_GUIDE.length).toBeLessThan(4_600);
  });
});

describe("code projects", () => {
  const t = (n: string) => codeProjectTools("u").find((x) => x.name === n)!;
  const files = [
    { path: "index.html", text: '<link rel="stylesheet" href="css/a.css"><h1>أهلا</h1><script src="./app.js"></script>' },
    { path: "css/a.css", text: "h1{color:red}" },
    { path: "app.js", text: 'document.title = "</script>";' },
  ];
  it("are written, searched, edited and previewed as one page", async () => {
    const r = await t("project_write").run({ title: "موقع", files }, ctx());
    expect(r.text).not.toContain("PROBLEMS");
    const id = /prj_[0-9a-f]{12}/.exec(r.text)![0];
    expect((await t("project_read").run({ id, search: "COLOR" }, ctx())).text).toBe("css/a.css:1: h1{color:red}");
    await t("project_edit").run({ id, edits: [{ path: "css/a.css", find: "red", replace: "blue" }] }, ctx());
    expect((await t("project_read").run({ id, paths: ["css/a.css"] }, ctx())).text).toContain("blue");
    const page = previewPage(Object.fromEntries(files.map((f) => [f.path, f.text])))!;
    expect(page).toContain("<style>h1{color:red}</style>");
    expect(page.match(/<\/script>/g)).toHaveLength(1);
  });
  it("report mistakes and refuse paths outside the project", async () => {
    expect(projectProblems({ "a.json": "{", "b.js": "let x = ;", "index.html": '<script src="gone.js"></script>', "m.js": "import x from 'y';\nawait x()" })).toHaveLength(3);
    for (const path of ["../x", "/etc/passwd", "a/../../b"]) await expect(t("project_write").run({ title: "x", files: [{ path, text: "" }] }, ctx())).rejects.toThrow("valid path");
    await expect(codeProjectTools("other")[2].run({ id: "prj_0123456789ab" }, ctx())).rejects.toThrow("no longer");
  });
});
