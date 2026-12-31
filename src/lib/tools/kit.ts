/** The brand, mockups, "make one like this", many photos at once, and product photo to ad. All drawn by workshop/kit.py. Server only. */
import { createHash } from "node:crypto";
import type { Tool, ToolContext, ToolResult } from "@/lib/agent/types";
import { extraDb, piDb } from "@/lib/server/pi";
import { bringScenes, runInWorkshop, WORK } from "@/lib/server/workshop";
import { answer, bring, fileName, giveMade, HANDED, kindOf, look, NOT_YET, obj, quote, type Shared, start, str } from "./workshop";

export interface Brand {
  name: string;
  second?: string;
  line?: string;
  slogan?: string;
  mood?: string;
  colors?: { main?: string; accent?: string };
  contact?: Record<string, string>;
  /** Made by itself with a logo; the user hasn't said yet that this is their brand. */
  auto?: boolean;
  logo?: { color: string; dark: string; black: string; white: string; has_line?: boolean };
}

const KIT = "python3 -W ignore /work/.kit.py";
const HEX = /^#[0-9a-f]{6}$/i;
const CONTACT = ["person", "role", "phone", "email", "website", "address"] as const;
const colorsOf = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).filter(([k, x]) => (k === "main" || k === "accent") && HEX.test(String(x))));
export const brandOf = (uid: string) => extraDb<Brand | null>("brand_get", { uid }).catch(() => null);

/** What the model knows about the brand in every message. */
export function brandNote(b: Brand | null): string {
  if (!b?.name) return "";
  const c = Object.entries(b.contact ?? {}).map(([k, v]) => `${k}: ${v}`).join(", ");
  return `\n\n# The user's saved brand
${[b.name, b.second, b.line].filter(Boolean).join(" / ")}. Colours: main ${b.colors?.main ?? "?"}, accent ${b.colors?.accent ?? "?"}. Letters: ${b.mood ?? "modern"}.${c ? ` Contact: ${c}.` : ""} Its logo has the id "brand" (on dark backgrounds "brand_dark"; "brand_white", "brand_black") for \`logo\`, \`image\`, \`photo\` and \`watermark\` of the workshop tools.
Use it by itself, without asking, for everything they want designed or written for themselves: colours and logo in make_design, product_ad, make_like and photo_batch, the main colour as accent_color of documents and slides. Not for somebody else's work, or when they want another look.`;
}

/** Saved logos travel under these names. */
const BRAND_ID = /^brand(?:_(dark|white|black|color))?$/;
export async function brandPicture(uid: string, id: string): Promise<Buffer | null> {
  const m = BRAND_ID.exec(id);
  if (!m) return null;
  const b = await brandOf(uid);
  const svg = b?.logo?.[(m[1] ?? "color") as "color"];
  if (typeof svg !== "string" || !svg) throw new Error("There is no saved brand with a logo yet. Make one with make_logo, or use the id of a picture.");
  const sharp = (await import("sharp")).default;
  return sharp(Buffer.from(svg), { density: 160 }).resize({ width: 1600, height: 1600, fit: "inside" }).png().toBuffer();
}

const PICTURE = /^(png|jpg|webp)$/;
const key = (v: string) => createHash("sha256").update(v.split("?")[0]).digest("hex").slice(0, 10);

function tools(o: Shared) {
  const put = async (box: Awaited<ReturnType<typeof start>>["box"], dir: string, id: unknown, ctx: ToolContext, as?: string): Promise<string> => {
    const bytes = await bring(str(id, 400), o, ctx);
    const kind = kindOf(bytes, "");
    if (!PICTURE.test(kind)) throw new Error("Pictures must be png, jpg or webp.");
    const name = `${as ?? `pic_${key(str(id, 400))}`}.${kind}`;
    await box.writeFiles([{ path: `${WORK}/${dir}/${name}`, content: bytes }], { signal: ctx.signal });
    return name;
  };
  /** Runs one command, shows the result, and hands it over in the same call unless something must be looked at first. */
  const run = async (dir: string, cmd: string, job: unknown, name: string, see: string[], give: boolean, ctx: ToolContext, box: Awaited<ReturnType<typeof start>>["box"], after: string): Promise<ToolResult> => {
    const said: string[] = [];
    await box.writeFiles([{ path: `${WORK}/${dir}/job.json`, content: JSON.stringify(job) }], { signal: ctx.signal });
    const r = await runInWorkshop(box, `cd ${dir} && : > made.txt && ${KIT} ${cmd} job.json --name ${quote(name)}`, ctx.signal);
    said.push(r.out.slice(-3_000));
    if (r.code !== 0) return answer([...said, "Nothing was made. Read the reason, correct it and call again. Never say it is done."], null, [], "the last call failed: nothing was made for the user yet.");
    const out = give ? await giveMade(box, dir, said, o, ctx) : null;
    said.push(out ? `${HANDED} ${after}` : `${NOT_YET} Look closely; then the same call with give: true, or corrected.`);
    return answer(said, out, await look(box, see.map((f) => `${dir}/${f}`), [], ctx), out ? null : "it is made but the user has nothing. Call the same tool again with give: true.");
  };
  return { put, run };
}

export function kitTools(o: Shared): Tool[] {
  const { put, run } = tools(o);
  const NAME = { type: "string", description: "Name for the files, latin letters" };
  const COLORS = { type: "object", properties: { main: { type: "string", description: "#rrggbb" }, accent: { type: "string", description: "#rrggbb" } }, description: "Only to differ from the saved brand" };

  const brandKit: Tool = {
    name: "brand_kit",
    description:
      "The user's brand (هوية بصرية). do: make → the whole identity from the saved logo in one go: business card (both sides), letterhead (pdf and Word), covers for Facebook, X, LinkedIn and YouTube, profile picture, post and story frames, watermarks, brand guide, in one zip. do: save → keep or change contact details, colours or slogan of the brand. do: show, clear. Needs a logo first (make_logo saves it by itself). Use only contact details the user gave; missing ones are left out.",
    parameters: {
      type: "object",
      properties: {
        do: { type: "string", enum: ["make", "save", "show", "clear"] },
        contact: { type: "object", properties: Object.fromEntries(CONTACT.map((k) => [k, { type: "string" }])), description: "person and role are for the business card" },
        colors: COLORS,
        slogan: { type: "string" },
      },
      required: ["do"],
    },
    maxResultChars: 5_000,
    preview: (a) => str(a.do, 10),
    async run(args, ctx) {
      const b = await brandOf(o.uid);
      if (args.do === "clear") {
        await extraDb("brand_clear", { uid: o.uid });
        return { text: "The saved brand is gone." };
      }
      if (!b) throw new Error("No brand is saved yet. Make the logo first with make_logo (name + symbols, then pick + give): it is saved as their brand.");
      const contact = Object.fromEntries(CONTACT.flatMap((k) => (typeof obj(args.contact)[k] === "string" ? [[k, str(obj(args.contact)[k], 120)]] : [])));
      const next: Brand = { ...b, contact: { ...b.contact, ...contact }, colors: { ...b.colors, ...colorsOf(args.colors) }, ...(typeof args.slogan === "string" ? { slogan: str(args.slogan, 80) } : {}), auto: undefined };
      if (args.do !== "show") await extraDb("brand_put", { uid: o.uid, data: next });
      const brief = { ...next, logo: undefined };
      if (args.do !== "make") return { text: `${args.do === "save" ? "Saved. " : ""}${JSON.stringify(brief)}` };
      const { box } = await start(o, ctx);
      const name = fileName(next.second || (/^[\w -]+$/.test(next.name) ? next.name : "brand"), "brand").replace(/ +/g, "-");
      return run("brand", "brand", next, name, [`${name}-overview.png`], true, ctx, box, "Say in two or three short lines what is in the zip, and which details are missing (listed) if any: they can just be told, and the set is made again.");
    },
  };

  const SCENES = ["mug", "shirt", "bag", "phone", "shop", "cards", "billboard"];
  const mockup: Tool = {
    name: "mockup",
    description:
      "Show a logo, design or picture on real things (موك اب، شكله على كوب، تيشيرت، واجهة محل): mug, shirt, bag, phone (on its SCREEN; a logo on the BACK of a phone is not this: generate_image of the plain back, then edit_photo), shop (sign), cards (business cards: `image` front, `second` back), billboard. The design itself isn't redrawn: right angle, light and folds are kept. For \"how would it look on…\". Never use generate_image or edit_image for this.",
    parameters: {
      type: "object",
      properties: {
        image: { type: "string", description: 'Id of the picture (img_…, upload_…), or "brand" for the saved logo' },
        second: { type: "string", description: "cards: the other side" },
        scenes: { type: "array", maxItems: 6, items: { type: "string", enum: SCENES }, description: "Three that suit the business if none were named" },
        file: NAME,
      },
      required: ["image", "scenes"],
    },
    maxResultChars: 4_000,
    preview: (a) => (Array.isArray(a.scenes) ? a.scenes.join(", ") : undefined),
    async run(args, ctx) {
      const scenes = (Array.isArray(args.scenes) ? args.scenes : []).filter((s): s is string => SCENES.includes(String(s))).slice(0, 6);
      if (!scenes.length) throw new Error(`scenes: choose from ${SCENES.join(", ")}.`);
      const { box } = await start(o, ctx);
      const image = await put(box, "mock", args.image, ctx);
      const second = str(args.second, 400) ? await put(box, "mock", args.second, ctx) : undefined;
      await bringScenes(box, "mock", scenes, ctx.signal);
      return run("mock", "mockup", { image, second, scenes }, fileName(args.file, "mockup"), ["look.png"], true, ctx, box, "One short line; offer another scene.");
    },
  };

  const likeKey = `lk:${createHash("sha256").update(`${o.uid}:${o.chat}`).digest("hex").slice(0, 40)}`;
  const like: Tool = {
    name: "make_like",
    description:
      "Make a NEW design in the style of one the user likes (اعمل زي ده، نفس الستايل): its colours, shapes, order and sizes, with the user's own words, photo and logo; editable psd, pdf, svg, png. Arabic words turn the layout right-to-left by themselves. Step 1: only `reference` → its slots (numbered words with size and place), colours and shapes. Step 2: `reference` + `texts` (+ recolor, photo, logo, fonts) → look. Step 3: give: true. To change only the words of the user's OWN design use change_design instead. Never copy somebody else's logo, brand name or character: leave those slots and shapes out.",
    parameters: {
      type: "object",
      properties: {
        reference: { type: "string", description: "Id of the picture they like" },
        texts: { type: "object", description: 'Slot number → the new words, or {"text", "font", "color", "align", "box"}. Words of about the same length; leave a slot out if there is nothing for it. Only facts the user gave.' },
        recolor: { type: "object", description: "Colour in the reference (#rrggbb, from the palette) → the new colour. Use the user's brand colours, or a palette of your own, so it is theirs and not a copy." },
        photo: { type: "string", description: "Id of the user's picture for the picture place" },
        photo_box: { type: "array", items: { type: "number" }, description: "[left, top, right, bottom] in percent, if it should be elsewhere" },
        logo: { type: "string", description: '"brand", "brand_dark" or a picture id' },
        logo_box: { type: "array", items: { type: "number" } },
        without: { type: "array", items: { type: "string" }, description: "Shapes to leave out: area3…" },
        title_font: { type: "string" },
        body_font: { type: "string" },
        adjust: { type: "array", items: { type: "object" }, description: '[{"id": "text2", "size": 60, "y": 500}]' },
        formats: { type: "array", items: { type: "string", enum: ["psd", "pdf", "svg", "png"] } },
        file: NAME,
        give: { type: "boolean" },
      },
      required: ["reference"],
    },
    maxResultChars: 7_000,
    preview: (a) => (a.texts ? Object.values(obj(a.texts)).map((t) => (typeof t === "string" ? t : str(obj(t).text, 40))).join(" · ").slice(0, 80) : undefined),
    async run(args, ctx) {
      const { box, fresh } = await start(o, ctx);
      const said: string[] = [];
      const dir = `like_${key(str(args.reference, 400))}`;
      const last = (await piDb<{ value?: { ref: string; args: Record<string, unknown> } } | null>("kv_get", { key: likeKey }).catch(() => null))?.value;
      const has = (k: string) => args[k] !== undefined;
      const more = ["texts", "recolor", "photo", "photo_box", "logo", "logo_box", "without", "title_font", "body_font", "adjust", "formats"].filter(has);
      if (args.give === true && !more.length) {
        const out = fresh ? null : await giveMade(box, dir, said, o, ctx);
        if (!out) throw new Error("There is no finished result here (any more): send `reference` and `texts` again.");
        return answer(said, out);
      }
      const ready = !fresh && (await runInWorkshop(box, `test -s ${dir}/study.json && echo yes`, ctx.signal)).out.includes("yes");
      if (!ready) {
        const ref = await put(box, dir, args.reference, ctx, "reference");
        const r = await runInWorkshop(box, `cd ${dir} && ${KIT} study ${ref}`, ctx.signal);
        if (r.code !== 0) throw new Error(r.out.slice(-300));
        if (!more.length) {
          said.push(r.out.slice(0, 5_000), "Next: the same `reference` with `texts` for these slots (and recolor, photo, logo). Words the program couldn't read are given a `box` of their own.");
          return answer(said, null, await look(box, [`${dir}/${ref}`], said, ctx));
        }
      } else if (!more.length) {
        const d = await runInWorkshop(box, `cd ${dir} && python3 -c "import json;d=json.load(open('study.json'));[s.pop('d',0) for s in d['areas']];print(json.dumps(d,ensure_ascii=False))"`, ctx.signal);
        return answer([d.out.slice(0, 5_000), "Next: `texts`."], null);
      }
      // What was said before stays; only what is new changes.
      const was = last?.ref === str(args.reference, 400) ? last.args : {};
      const now: Record<string, unknown> = { ...was, ...Object.fromEntries(more.map((k) => [k, k === "texts" || k === "recolor" ? { ...obj(was[k]), ...obj(args[k]) } : args[k]])) };
      const job = { ...now, ...(now.photo ? { photo: `${WORK}/${dir}/${await put(box, dir, now.photo, ctx)}` } : {}), ...(now.logo ? { logo: `${WORK}/${dir}/${await put(box, dir, now.logo, ctx)}` } : {}) };
      const formats = [...new Set(["png", ...(Array.isArray(now.formats) ? now.formats.map(String).filter((f) => ["psd", "pdf", "svg"].includes(f)) : ["pdf"])])];
      await box.writeFiles([{ path: `${WORK}/${dir}/job.json`, content: JSON.stringify(job) }], { signal: ctx.signal });
      const r = await runInWorkshop(box, `cd ${dir} && : > made.txt && ${KIT} like job.json && make build in.json --name ${quote(fileName(args.file ?? now.file, "design"))} --formats ${formats.join(",")}`, ctx.signal);
      said.push(r.out.slice(-4_000));
      const ok = r.code === 0;
      await piDb("kv_put", { key: likeKey, value: { ref: str(args.reference, 400), args: now } }).catch(() => undefined);
      const out = ok && args.give === true ? await giveMade(box, dir, said, o, ctx) : null;
      said.push(ok ? (out ? HANDED : `${NOT_YET} Compare with the reference: same spirit, the user's words complete and right, nothing of the old words left, colours their own? Then give: true. Otherwise only what changes (texts, adjust with the ids, recolor, without).`) : "Nothing was saved. Correct what is named (shorter words, adjust with the ids) and send only that.");
      return answer(said, out, await look(box, r.out.includes("full.png") ? [`${dir}/full.png`] : [], [], ctx), out ? null : "the design in this style isn't handed over yet. Call make_like again with give: true (or corrected).");
    },
  };

  const batch: Tool = {
    name: "photo_batch",
    description:
      "Work on many photos in one go, like a photographer's studio (استوديو المصور): a watermark on all (the saved logo or a name, white or black by itself, whichever reads better), one even tone, and sizes for Instagram and stories, given as one zip with an overview. Photos come as ids, or as a zip the user uploaded (up_…, up to 80 photos). The originals' full size is kept unless sizes are wanted.",
    parameters: {
      type: "object",
      properties: {
        photos: { type: "array", maxItems: 20, items: { type: "string" }, description: "Ids (upload_…, img_…)" },
        zip: { type: "string", description: "Id of an uploaded zip (up_…)" },
        watermark: {
          type: "object",
          properties: { text: { type: "string" }, logo: { type: "string", description: '"brand" or a picture id' }, place: { type: "string", enum: ["bottom-right", "bottom-left", "top-right", "top-left", "bottom", "top", "center"] }, size: { type: "number", description: "Percent of the width, 18 is usual" }, opacity: { type: "number", description: "0.1 to 1; 0.65 is usual, 0.4 quiet" } },
        },
        tone: { type: "string", enum: ["even", "warm", "clean", "bw", "match"], description: "even: light and white balance alike in all; match: like the photo in `like`. Leave out to keep the colours." },
        like: { type: "string", description: "For match: id of the photo whose look they want" },
        sizes: { type: "array", items: { type: "string", enum: ["square", "portrait", "story", "landscape"] }, description: "Extra copies, cropped around the subject" },
        original: { type: "boolean", description: "false: only the sizes, not the full photo" },
        file: NAME,
      },
    },
    maxResultChars: 4_000,
    preview: (a) => (a.zip ? "zip" : Array.isArray(a.photos) ? `${a.photos.length}` : undefined),
    async run(args, ctx) {
      const ids = (Array.isArray(args.photos) ? args.photos : []).map((x) => str(x, 400)).filter(Boolean).slice(0, 20);
      const zip = str(args.zip, 400);
      if (!ids.length && !zip) throw new Error("Give `photos` (ids) or `zip` (an uploaded zip). For many photos ask the user to attach them as one zip.");
      const { box } = await start(o, ctx);
      const dir = "batch";
      await runInWorkshop(box, `mkdir -p ${dir} && find ${dir} -mindepth 1 -delete`, ctx.signal);
      const files: string[] = [];
      for (const [i, id] of ids.entries()) files.push(await put(box, dir, id, ctx, `photo-${i + 1}`));
      if (zip) await box.writeFiles([{ path: `${WORK}/${dir}/in.zip`, content: await bring(zip, o, ctx) }], { signal: ctx.signal });
      const w = obj(args.watermark);
      const mark = str(w.logo, 400) ? { ...w, file: await put(box, dir, BRAND_ID.test(str(w.logo, 400)) ? "brand_white" : w.logo, ctx, "mark") } : w.text ? w : undefined;
      const job = { files, ...(zip ? { zip: "in.zip" } : {}), watermark: mark, tone: args.tone, sizes: args.sizes, original: args.original !== false, ...(str(args.like, 400) ? { like: await put(box, dir, args.like, ctx, "like") } : {}) };
      const name = fileName(args.file, "photos");
      return run(dir, "batch", job, name, [`${name}-overview.png`], true, ctx, box, "Say how many photos and what was done, in one or two lines; name any that couldn't be opened.");
    },
  };

  const product: Tool = {
    name: "product_ad",
    description:
      "From one phone photo of a product to things that sell it (صورة منتج لإعلان): the product cut out on clean white, a transparent copy, finished ads in three sizes (post, portrait, story) and a 7-second video, all with the REAL product, nothing generated. Give the words and price the user told you; never invent a price, discount or promise. Write the selling text (post caption with the features they named, and hashtags) yourself in the reply.",
    parameters: {
      type: "object",
      properties: {
        photo: { type: "string", description: "Id of the photo" },
        box: { type: "array", items: { type: "number" }, description: "[left, top, right, bottom] in percent closely around the product. Always give it if there is anything else in the photo: look at the photo first." },
        title: { type: "string", description: "2 to 4 words" },
        line: { type: "string", description: "One short benefit" },
        price: { type: "string", description: "With currency, only if given" },
        old_price: { type: "string" },
        badge: { type: "string", description: "Very short: خصم 10%، جديد" },
        cta: { type: "string", description: "اطلبه الآن…" },
        contact: { type: "string" },
        colors: COLORS,
        logo: { type: "boolean", description: "The saved logo on it (default true if there is one)" },
        video: { type: "boolean", description: "Default true" },
        file: NAME,
        give: { type: "boolean", description: "true when you are sure of the box; else you see it first" },
      },
      required: ["photo", "title"],
    },
    maxResultChars: 4_000,
    preview: (a) => str(a.title, 60),
    async run(args, ctx) {
      const { box } = await start(o, ctx);
      const dir = "product";
      const b = await brandOf(o.uid);
      const photo = await put(box, dir, args.photo, ctx, "photo");
      const own = b && args.logo !== false && b.logo?.dark;
      if (own) await box.writeFiles([{ path: `${WORK}/${dir}/logo.svg`, content: b.logo!.dark }], { signal: ctx.signal });
      const words = Object.fromEntries(["title", "line", "price", "old_price", "badge", "cta", "contact"].map((k) => [k, str(args[k], 90)]));
      const job = { photo, box: Array.isArray(args.box) && args.box.length === 4 ? args.box : undefined, ...words, contact: words.contact || b?.contact?.phone || "", colors: { ...(b?.colors ?? {}), ...colorsOf(args.colors) }, mood: b?.mood, ...(own ? { logo: "logo.svg" } : {}), video: args.video !== false };
      const name = fileName(args.file, "product");
      return run(dir, "product", job, name, [`${name}-overview.png`], args.give === true, ctx, box, "Then the caption for the post, ready to copy.");
    },
  };
  return [brandKit, mockup, like, batch, product];
}
