import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runAgent } from "@/lib/agent/loop";
import type { AgentEvent, MadeFile, MadeImage, MadeStore, Tool, ToolContext, ToolResult } from "@/lib/agent/types";
import { asksForWords, needsWords, wantsPictureOnly } from "@/lib/agent/words";
import type { DesignSpec } from "@/lib/image/editor";
import { buildToolGroups, buildTools } from "@/lib/tools";
import { documentTools } from "@/lib/tools/documents";
import { designComposeTool, editDesignTool, imageAddTextTool, imageAdjustTool, imageCropResizeTool } from "@/lib/tools/imageEdit";
import { editImageTool } from "@/lib/tools/images";
import { applyPatch } from "@/lib/tools/patch";

/** A store that outlives a reply, as the database does. */
function lastingStore(): MadeStore & { images: Map<string, MadeImage>; files: Map<string, MadeFile> } {
  const images = new Map<string, MadeImage>();
  const files = new Map<string, MadeFile>();
  return { images, files, image: async (id) => images.get(id) ?? null, keepImage: (id, m) => void images.set(id, structuredClone(m)), file: async (id) => files.get(id) ?? null, keepFile: (id, m) => void files.set(id, structuredClone(m)), settle: async () => undefined };
}
/** A new reply: nothing in memory, only what was kept. */
const turn = (made: MadeStore, over: Partial<ToolContext> = {}): ToolContext => ({ apiKey: "k", baseURL: "https://meta.test/v1", model: "m", thinking: "low", imageRefs: new Map(), made, serverKey: false, clientId: "c", memories: [], emit: () => undefined, ...over });
const picture = async (color: string, w = 768, h = 1344) => `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: color } }).png().toBuffer()).toString("base64")}`;
const run = async (tool: Tool, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> => {
  const r = await tool.run(args, ctx);
  // What the loop does with every picture.
  for (const i of r.images ?? []) ctx.made.keepImage(i.id, { url: i.url, ...(i.design ? { design: i.design } : {}) });
  return r;
};
const pixels = async (url: string, region: { left: number; top: number; width: number; height: number }) => sharp(Buffer.from(url.split(",")[1], "base64")).extract(region).removeAlpha().raw().toBuffer();
const mean = async (url: string, region: { left: number; top: number; width: number; height: number }) => (await sharp(await sharp(Buffer.from(url.split(",")[1], "base64")).extract(region).png().toBuffer()).stats()).channels.map((c) => Math.round(c.mean));
/** Largest average difference a person can't see (saved pictures are WebP). */
const looksSame = (a: Buffer, b: Buffer) => a.reduce((n, x, i) => n + Math.abs(x - b[i]), 0) / a.length < 1;
const near = (got: number[], want: number[]) => want.forEach((w, i) => expect(Math.abs(got[i] - w)).toBeLessThanOrEqual(3));
afterEach(() => vi.unstubAllGlobals());

describe("words on a picture are layers", () => {
  it("changes only the words, in a later reply, with no image model and no daily image", async () => {
    const made = lastingStore();
    made.keepImage("img_base00000001", { url: await picture("#204060") });
    const first = await run(imageAddTextTool, { image_id: "img_base00000001", text: "دقيقة واحدة", anchor: "top", size_pct: 11 }, turn(made));
    const second = await run(imageAddTextTool, { image_id: first.images![0].id, text: "من دلوقتي يجهّز لك بكرة Zamil", anchor: "bottom", size_pct: 7 }, turn(made));
    const spec = second.images![0].design as DesignSpec;
    expect(spec.background?.image_id).toBe("img_base00000001");
    expect(spec.layers).toHaveLength(2);

    const api = vi.fn();
    vi.stubGlobal("fetch", api);
    const quota = vi.fn();
    const edited = await run(editDesignTool, { image_id: second.images![0].id, replace_text: [{ find: "يجهّز لك بكرة Zamil", replace: "Zamil يجهّز لك بكرة" }] }, turn(made, { serverKey: true, consumeQuota: quota }));
    expect(api).not.toHaveBeenCalled();
    expect(quota).not.toHaveBeenCalled();
    const after = edited.images![0];
    expect((after.design as DesignSpec).layers.map((l) => (l as { text: string }).text)).toEqual(["دقيقة واحدة", "من دلوقتي Zamil يجهّز لك بكرة"]);
    // The title and the middle of the picture are the same, as before; the changed line is not.
    const top = { left: 0, top: 0, width: 768, height: 900 };
    expect(looksSame(await pixels(after.url, top), await pixels(second.images![0].url, top))).toBe(true);
    const line = { left: 0, top: 1100, width: 768, height: 240 };
    expect(looksSame(await pixels(after.url, line), await pixels(second.images![0].url, line))).toBe(false);
  });

  it("changes one layer, removes, adds, and gives back the clean picture", async () => {
    const made = lastingStore();
    made.keepImage("img_base00000001", { url: await picture("#204060") });
    const d = await run(designComposeTool, { width: 768, height: 1344, background: { image_id: "img_base00000001" }, layers: [{ type: "rect", anchor: "bottom", height_pct: 20, color: "#c0392b", opacity: 1 }, { type: "text", text: "جرّبه الآن", anchor: "bottom", color: "#ffffff" }] }, turn(made));
    const id = d.images![0].id;
    const e = await run(editDesignTool, { image_id: id, change: [{ layer: 1, color: "#00aa00" }], add: [{ type: "text", text: "Zamil", anchor: "top" }] }, turn(made));
    const s = e.images![0].design as DesignSpec;
    expect(s.layers).toMatchObject([{ type: "rect", color: "#00aa00", height_pct: 20 }, { text: "جرّبه الآن", color: "#ffffff" }, { text: "Zamil" }]);
    const bare = await run(editDesignTool, { image_id: e.images![0].id, remove_words: true }, turn(made));
    expect((bare.images![0].design as DesignSpec).layers).toHaveLength(0);
    near(await mean(bare.images![0].url, { left: 0, top: 1200, width: 768, height: 100 }), [0x20, 0x40, 0x60]);
    // Every version is still there: "go back" is the earlier id.
    expect(await made.image(id)).toMatchObject({ design: { layers: [{ color: "#c0392b" }, {}] } });
  });

  it("says what is written when the words aren't found, and what to do when they are part of the picture", async () => {
    const made = lastingStore();
    made.keepImage("img_base00000001", { url: await picture("#204060") });
    const t = await run(imageAddTextTool, { image_id: "img_base00000001", text: "أهلًا\nبك", anchor: "center" }, turn(made));
    await expect(editDesignTool.run({ image_id: t.images![0].id, replace_text: [{ find: "وداعا", replace: "x" }] }, turn(made))).rejects.toThrow(/1\. text "أهلًا بك"/);
    await expect(editDesignTool.run({ image_id: "img_base00000001", replace_text: [{ find: "وداعا", replace: "x" }] }, turn(made))).rejects.toThrow(/edit_image/);
    // Copied without the line break and the marks.
    const ok = await run(editDesignTool, { image_id: t.images![0].id, replace_text: [{ find: "أهلا بك", replace: "مرحبًا" }] }, turn(made));
    expect((ok.images![0].design as DesignSpec).layers[0]).toMatchObject({ text: "مرحبًا" });
  });

  it("an AI change works on the picture under the words and puts them back", async () => {
    const made = lastingStore();
    made.keepImage("img_base00000001", { url: await picture("#204060") });
    const t = await run(imageAddTextTool, { image_id: "img_base00000001", text: "دقيقة واحدة", anchor: "top" }, turn(made));
    const green = (await picture("#108030")).split(",")[1];
    const sent: { images?: unknown[]; prompt?: string }[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ data: [{ b64_json: green }], output_format: "png", size: "768x1344" }));
    });
    const c = turn(made);
    c.imageRefs.set("upload_marked", await picture("#ff0000"));
    const e = await run(editImageTool, { image_ids: [t.images![0].id], marked_id: "upload_marked", prompt: "Turn the phone around" }, c);
    const body = JSON.stringify(sent[0]);
    expect(body).toContain((await made.image("img_base00000001"))!.url.split(",")[1].slice(0, 60));
    expect(sent[0].prompt).toMatch(/only a guide/);
    const after = e.images![0];
    expect((after.design as DesignSpec).layers).toMatchObject([{ text: "دقيقة واحدة" }]);
    near(await mean(after.url, { left: 0, top: 900, width: 768, height: 300 }), [0x10, 0x80, 0x30]);
    // And the words can still be changed.
    const again = await run(editDesignTool, { image_id: after.id, replace_text: [{ find: "دقيقة", replace: "ساعة" }] }, turn(made));
    expect((again.images![0].design as DesignSpec).layers).toMatchObject([{ text: "ساعة واحدة" }]);
  });

  it("keeps an attached photo under the words, and lays a design out again for another size", async () => {
    const made = lastingStore();
    const c = turn(made);
    c.imageRefs.set("upload_1", await picture("#336699", 3000, 2000));
    const t = await run(imageAddTextTool, { image_id: "upload_1", text: "خصم 20%", anchor: "bottom" }, c);
    const spec = t.images![0].design as DesignSpec;
    expect(spec).toMatchObject({ width: 1536, height: 1024 });
    expect(spec.background?.image_id).toMatch(/^img_/);
    const story = await run(imageCropResizeTool, { image_id: t.images![0].id, width: 1080, height: 1920 }, turn(made));
    expect(story.images![0].design).toMatchObject({ width: 1080, height: 1920, layers: [{ text: "خصم 20%" }] });
    const light = await run(imageAdjustTool, { image_id: t.images![0].id, brightness: 1.2 }, turn(made));
    expect((light.images![0].design as DesignSpec).layers.map((l) => l.type)).toEqual(["adjust", "text"]);
  });
});

describe("nobody asked for words", () => {
  it("tells a picture from a design with words", () => {
    for (const t of ["صورة Stories لإعلان \"دقيقة واحدة\"", "أعمل صور لهذه الإعلانات", "انشاء صورة قطة علي القمر", "صورة أرنب كرتوني", "a photo for my ad", "صورة عيد من غير كتابة", "poster image without text"]) expect([t, wantsPictureOnly(t)]).toEqual([t, true]);
    for (const t of ["صورة مكتوب عليها عيد مبارك", "اعمل صورة واكتب عليها خصم 20%", "اعمل بوستر لمطعم", "بطاقة دعوة فرح", "منيو كافيه", "صورة عليها \"رمضان كريم\"", "poster for my shop", "a picture with the text Hello"]) expect([t, wantsPictureOnly(t)]).toEqual([t, false]);
    expect(asksForWords("a wood texture image")).toBe(false);
    expect(needsWords("صمم إعلان لمحل ورد")).toBe(true);
    expect(needsWords("صورة لإعلان محل ورد")).toBe(false);
  });

  const talk = async (ask: string, calls: { name: string; args: (ids: string[]) => Record<string, unknown> }[]) => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ data: [{ b64_json: (await picture("#204060")).split(",")[1] }], output_format: "png", size: "768x1344" })));
    const events: AgentEvent[] = [];
    const made = lastingStore();
    let n = 0;
    const answers: string[] = [];
    const ids = () => events.flatMap((e) => (e.type === "image" ? [e.image.id] : []));
    const r = await runAgent({
      auth: { apiKey: "k", baseURL: "https://meta.test/v1" }, model: "m", thinking: "low", systemPrompt: "s", turns: [{ role: "user", content: ask }], made,
      tools: buildTools({ webSearch: false, memory: false }), toolGroups: buildToolGroups(), preloadGroups: ["image_editing"], emit: (e) => events.push(e),
      chat: (async (_a: unknown, req: { messages: { role: string; content?: unknown }[] }) => {
        answers.push(String(req.messages.at(-1)?.content ?? ""));
        const c = calls[n++];
        return c ? { content: "", toolCalls: [{ id: `c${n}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args(ids())) } }], finishReason: "tool_calls" } : { content: "تمام", toolCalls: [], finishReason: "stop" };
      }) as never,
    });
    return { r, answers, made };
  };

  it("stops writing on a plain picture, and lets it through when words were asked for", async () => {
    const calls = [{ name: "generate_image", args: () => ({ prompt: "a man" }) }, { name: "image_add_text", args: (ids: string[]) => ({ image_id: ids[0], text: "جرّبه الآن" }) }];
    const plain = await talk("صورة Stories لإعلان زميل", calls);
    expect(plain.answers.at(-1)).toMatch(/asked for a picture, not for words/);
    expect(plain.r.reply.images).toHaveLength(1);
    expect(plain.r.reply.images![0].design).toBeUndefined();
    const asked = await talk("صورة لإعلان زميل واكتب عليها جرّبه الآن", calls);
    expect(asked.r.reply.images).toHaveLength(1);
    expect(asked.r.reply.images![0].design).toMatchObject({ layers: [{ text: "جرّبه الآن" }] });
    // The picture before the words is hidden from the reply but kept for the next one.
    const under = (asked.r.reply.images![0].design as DesignSpec).background!.image_id!;
    expect(asked.made.images.has(under)).toBe(true);
  });
});

describe("documents and montage change in place", () => {
  it("applies only the named changes", () => {
    const doc = { title: "عرض سعر", sections: [{ heading: "أ", table: { rows: [["كرسي", "850"], ["مكتب", "2000"]] } }, { heading: "ب" }, { heading: "ج" }] };
    const out = applyPatch(doc, { replace: [{ find: "850", replace: "900" }], set: [{ path: "accent_color", value: "#0a7" }, { path: "sections[0].table.rows[1][1]", value: "2100" }], insert: [{ path: "sections[end]", value: { heading: "د" } }], remove: ["sections[1]", "sections[2]"] });
    expect(out).toEqual({ title: "عرض سعر", accent_color: "#0a7", sections: [{ heading: "أ", table: { rows: [["كرسي", "900"], ["مكتب", "2100"]] } }, { heading: "د" }] });
    expect(doc.sections).toHaveLength(3);
    expect(() => applyPatch(doc, { replace: [{ find: "غير موجود", replace: "x" }] })).toThrow(/not in the current content/);
    expect(() => applyPatch({ a: "x x" }, { replace: [{ find: "x", replace: "y" }] })).toThrow(/appears 2 times/);
    expect(() => applyPatch(doc, { set: [{ path: "sections[9].heading", value: "x" }] })).toThrow(/nothing at/);
    expect(() => applyPatch(doc, { set: [{ path: "__proto__.x", value: 1 }] })).toThrow(/not a valid path/);
  });

  it("changes one cell of a workbook in a later reply and keeps the rest", async () => {
    const made = lastingStore();
    const tool = (n: string) => documentTools.find((t) => t.name === n)!;
    const first = await tool("create_xlsx").run({ title: "مصاريف", headers: ["البند", "المبلغ"], rows: [["إيجار", "5000"], ["أكل", "3000"]], totals: true }, turn(made));
    const id = (JSON.parse(first.files![0].spec!) as { id: string }).id;
    expect(id).toMatch(/^doc_[0-9a-f]{12}$/);
    const second = await tool("edit_made_file").run({ id, replace: [{ find: "3000", replace: "3500" }] }, turn(made));
    expect((JSON.parse(second.files![0].spec!) as { args: unknown }).args).toEqual({ title: "مصاريف", headers: ["البند", "المبلغ"], rows: [["إيجار", "5000"], ["أكل", "3500"]], totals: true });
    expect(second.files![0].name).toBe(first.files![0].name);
    await expect(tool("edit_made_file").run({ id, set: [{ path: "rows", value: "no" }] }, turn(made))).rejects.toThrow(/no longer be valid/);
  });
});
