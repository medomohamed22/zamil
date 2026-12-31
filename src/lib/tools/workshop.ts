/** The agent's hands in the workshop (see lib/server/workshop). Server only. */
import { createHash } from "node:crypto";
import type { Sandbox } from "@vercel/sandbox";
import type { ProducedFile, ProducedImage, Tool, ToolContext } from "@/lib/agent/types";
import { isUploadId } from "@/lib/uploadId";
import { storeMedia } from "@/lib/server/media";
import { safeFetch } from "@/lib/server/safeUrl";
import { piDb } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";
import { keepPicture } from "@/lib/server/sites";
import { originalOf } from "@/lib/server/uploads";
import { openWorkshop, runInWorkshop, WORK } from "@/lib/server/workshop";

const MIMES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  mp4: "video/mp4",
  svg: "image/svg+xml",
  zip: "application/zip",
};
const PICTURES = /\.(png|jpe?g|webp)$/i;
const MAX_OUT = 48_000_000;
export const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** A plain file name inside the work folder: no paths out of it, nothing hidden. */
export const inWork = (v: unknown): string | null => {
  const p = str(v, 200).replace(/^\/work\//, "").replace(/^\.\//, "");
  return p && !p.startsWith("/") && !p.split("/").some((x) => x === ".." || x.startsWith(".")) && /^[^\u0000-\u001f"'`$\\]+$/.test(p) ? p : null;
};

export type Shared = { closing?: boolean; /** Touched on the screen: works on exactly the picture shown, with the selections made there. */ direct?: boolean; masks?: Map<string, Buffer>; uid: string; chat: string; files: Map<string, string>; later: (work: () => Promise<unknown>) => void };

export function workshopTool(o: Shared): Tool {
  return {
    name: "workshop",
    description:
      "Work on files on a real Linux computer, like a person at a desk: open and change designs (pdf, ai, eps, svg, psd, png, jpg), documents and archives, convert, prepare for print, check the result with your own eyes, and hand over the finished files. Bash, Python 3 (PyMuPDF, Pillow, OpenCV, pandas, python-docx/pptx, openpyxl…), Inkscape, Ghostscript, LibreOffice, ImageMagick, ffmpeg, Tesseract, 130 Latin and Arabic font files. No internet: bring files in with `files`. The folder /work stays while you work in this chat.",
    parameters: {
      type: "object",
      properties: {
        files: {
          type: "array",
          maxItems: 8,
          description: "Bring in before running. from = the id of a picture (img_…, upload_…), an uploaded file (up_…), a file made in this chat (file_…), or a download address exactly as a connected site gave it.",
          items: { type: "object", properties: { from: { type: "string" }, name: { type: "string", description: "Name to save it under, with its extension" } }, required: ["from", "name"] },
        },
        run: { type: "string", description: "Bash script, run in /work. Keep its output short." },
        look: { type: "array", maxItems: 2, items: { type: "string" }, description: "Pictures (png/jpg in /work) to see yourself afterwards" },
        give: { type: "array", maxItems: 6, items: { type: "string" }, description: "Finished files to give the user: pictures are shown at full quality, others as files to download. Only when the result has been checked." },
      },
      required: ["run"],
    },
    maxResultChars: 12_000,
    preview: (a) => (Array.isArray(a.give) && a.give.length ? a.give.map(String).join(", ").slice(0, 80) : /\bdesign (\w+)/.exec(str(a.run, 4_000))?.[0] ?? undefined),
    async run(args, ctx) {
      if (!(await sharedLimit("workshop", o.uid, 120, 3_600_000)).ok) throw new Error("The workshop was used very often in the last hour. Finish with what you have.");
      const { box, fresh } = await openWorkshop(o.uid, o.chat, o.later, ctx.signal);
      const said: string[] = [];
      if (fresh) said.push("(A clean workshop: files from earlier have to be brought in again.)");
      const wanted = Array.isArray(args.files) ? (args.files as Record<string, unknown>[]).slice(0, 8) : [];
      for (const f of wanted) {
        const name = inWork(f.name);
        if (!name) throw new Error(`"${str(f.name, 80)}" can't be a file name here. Use a plain name such as design.zip.`);
        const bytes = await bring(str(f.from, 4_000), o, ctx);
        await box.writeFiles([{ path: `${WORK}/${name}`, content: bytes }], { signal: ctx.signal });
        said.push(`Brought in ${name} (${Math.max(1, Math.round(bytes.length / 1024))} KB).`);
      }
      const r = await runInWorkshop(box, str(args.run, 30_000), ctx.signal);
      said.push(r.out || "(no output)");
      if (r.code !== 0) said.push(`Exit code ${r.code}.`);
      // What the design command drew to be checked is always shown, asked for or not.
      const asked = Array.isArray(args.look) ? args.look : [];
      const script = str(args.run, 30_000);
      const auto = /\bdesign (replace|erase|write|place)\b/.test(script) ? ["after.png", "full.png"] : /\bdesign info\b/.test(script) ? ["preview.png"] : [];
      const viewImages = await look(box, [...new Set([...asked, ...(r.code === 0 ? auto : auto.slice(0, 1))])].slice(0, 2), said, ctx);
      // A failed run gives nothing: half-made files must not reach the user.
      const { images, files } = await give(box, r.code === 0 && Array.isArray(args.give) ? args.give : [], said, o, ctx);
      return { text: said.join("\n"), ...(viewImages.length ? { viewImages } : {}), ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) };
    },
  };
}

async function read(box: Sandbox, v: unknown, said: string[], ctx: ToolContext) {
  const name = inWork(v);
  const bytes = name ? await box.readFileToBuffer({ path: name, cwd: WORK }, { signal: ctx.signal }).catch(() => null) : null;
  if (!name || !bytes?.length) {
    said.push(`There is no file ${str(v, 80)} in /work.`);
    return null;
  }
  return { name, bytes };
}

export async function look(box: Sandbox, names: unknown[], said: string[], ctx: ToolContext): Promise<string[]> {
  const seen: string[] = [];
  for (const v of names) {
    const f = await read(box, v, said, ctx);
    if (!f) continue;
    const sharp = (await import("sharp")).default;
    const small = await sharp(f.bytes).resize({ width: 1500, height: 1500, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 88 }).toBuffer().catch(() => null);
    if (small) seen.push(`data:image/jpeg;base64,${small.toString("base64")}`);
    else said.push(`${f.name} isn't a picture that can be looked at.`);
  }
  return seen;
}

async function give(box: Sandbox, names: unknown[], said: string[], o: Shared, ctx: ToolContext): Promise<{ images: ProducedImage[]; files: ProducedFile[] }> {
  const images: ProducedImage[] = [];
  const files: ProducedFile[] = [];
  for (const v of names.slice(0, 6)) {
    const f = await read(box, v, said, ctx);
    if (!f) continue;
    if (f.bytes.length > MAX_OUT) {
      said.push(`${f.name} is larger than 48 MB: make it smaller first.`);
      continue;
    }
    const short = f.name.split("/").at(-1)!;
    if (PICTURES.test(short)) {
      const image = await keepPicture(f.bytes, short.replace(/\.\w+$/, ""), ctx.signal);
      images.push(image);
      ctx.emit({ type: "image", image });
      said.push(`Given to the user: ${short} = ${image.id}, ${image.width}×${image.height}.`);
      continue;
    }
    const mime = MIMES[short.split(".").at(-1)!.toLowerCase()] ?? "application/octet-stream";
    const id = `file_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
    const stored = await storeMedia({ id, kind: "file", mime: mime === "video/mp4" ? "application/octet-stream" : mime, bytes: f.bytes, originalBytes: f.bytes.length, signal: ctx.signal });
    files.push({ name: short, mime, base64: "", size: f.bytes.length, id, url: stored.url, expiresAt: stored.expiresAt });
    o.files.set(id, stored.url);
    said.push(`Given to the user as a download card: ${short} (your id for it: ${id}; don't write it in the reply).`);
  }
  return { images, files };
}

export const quote = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
const PAPERS = new Set(["A3", "A4", "A5", "A6", "Letter"]);
const PAPER = /^(A3|A4|A5|Letter|\d{2,4}x\d{2,4})$/i;

const styleOf = (v: unknown) => (Number(v) === 2 || Number(v) === 3 ? Number(v) : 1);
const HEX = /^#?[0-9a-f]{6}$/i;
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const fileName = (v: unknown, or: string) => (inWork(v) ?? or).split("/").at(-1)!.replace(/\.\w{2,4}$/, "").slice(0, 60) || or;
const key = (v: string) => createHash("sha256").update(v.split("?")[0]).digest("hex").slice(0, 10);
export const HANDED = "The user has it now. Look at the pictures; only if something is wrong, correct it and send it again with give: true.";
export const NOT_YET = "THE USER HAS NOTHING YET.";

/** The files the last successful step made, listed by our programs in made.txt. */
export async function giveMade(box: Sandbox, dir: string, said: string[], o: Shared, ctx: ToolContext) {
  const made = (await runInWorkshop(box, `cat ${dir}/made.txt 2>/dev/null`, ctx.signal)).out.split("\n").map((x) => x.trim()).filter((x) => /\.\w{2,4}$/.test(x));
  if (!made.length) return null;
  const out = await give(box, made.map((f) => `${dir}/${f}`), said, o, ctx);
  if (out.files.length || out.images.length) closeAfter(o, box);
  return out;
}

/**
 * The work is handed over: the machine closes once this reply has ended, so its place is free for someone else.
 * Nothing is lost by it, files are kept by their ids and a new design by its description.
 */
export function closeAfter(o: Shared, box: Sandbox) {
  if (o.closing) return;
  o.closing = true;
  o.later(() => box.stop().catch(() => undefined));
}

export async function start(o: Shared, ctx: ToolContext) {
  if (!(await sharedLimit("workshop", o.uid, 120, 3_600_000)).ok) throw new Error("The workshop was used very often in the last hour. Finish with what you have.");
  return openWorkshop(o.uid, o.chat, o.later, ctx.signal);
}

export const answer = (said: string[], out: { images: ProducedImage[]; files: ProducedFile[] } | null, viewImages: string[] = [], owed?: string | null) => ({
  text: said.join("\n"),
  ...(out?.images.length ? { images: out.images } : {}),
  ...(out?.files.length ? { files: out.files } : {}),
  ...(viewImages.length ? { viewImages } : {}),
  ...(owed !== undefined ? { owed } : out ? { owed: null } : {}),
});
const NOT_GIVEN = "the design is finished but was never handed over, the user has no file. Call the same tool again with give: true.";
const NOT_MADE = "the last design call saved nothing, so the user has no file for this request.";

/**
 * Changing a finished design in two or three plain steps, without writing commands: open (its lines or layers come
 * back numbered), change (checked by the program: it saves nothing when something went wrong), give.
 */
export function changeDesignTool(o: Shared): Tool {
  return {
    name: "change_design",
    description:
      "Change a finished design file and keep everything else as it is: words, colours, pictures, hiding or moving parts. For photoshop files (psd, all layers stay), ai, eps, svg, pdf, png, jpg, and a zip with one of them. Step 1: only `file` → its lines or layers come back numbered, with a picture. Step 2: same `file` + `changes` → done exactly, checked, and shown to you. Step 3: `give: true` → the user gets the files. Only another format wanted, nothing changed: `file` + give: true. Use this before anything else for such requests.",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "The original: an id (img_…, upload_…, up_…, file_…) or the download address exactly as a connected site gave it. The same value in every step." },
        changes: {
          type: "array",
          maxItems: 16,
          description: "All changes together, always counted from the original.",
          items: {
            type: "object",
            properties: {
              n: { type: "integer", description: "The number from step 1" },
              was: { type: "string", description: "For words: what is written there now, letter by letter, as you see it in the picture" },
              now: { type: "string", description: "For words: the new words. \\n starts a new line. Leave out to keep the words." },
              color: { type: "string", description: "New colour of this text or plain shape, #rrggbb. A psd text of several lines: with `was` = one of its lines, only that line." },
              hide: { type: "boolean", description: "Take it away" },
              show: { type: "boolean", description: "psd only: show a hidden layer" },
              image: { type: "string", description: "Id of a picture (img_…, upload_…) to put here instead. In a psd: n is the picture's layer. In other files: give `box` too." },
              box: { type: "array", items: { type: "number" }, description: "Only with image outside a psd: left, top, right, bottom in percent of the page" },
              move: { type: "array", items: { type: "number" }, description: "psd only: [right, down] in percent of the page" },
            },
          },
        },
        font: { type: "string", description: "Only if asked for, or the matched font looked wrong" },
        scale: { type: "number", description: "Only if the new words looked too large or too small, e.g. 0.9" },
        align: { type: "string", enum: ["left", "center", "right"], description: "Only if they stood at the wrong side (not for psd)" },
        paper: { type: "string", description: "Paper for the pdf: A4 (default), A3, A5, Letter, WIDTHxHEIGHT in mm, or keep (the design's own size). For a psd: only if a pdf is wanted too." },
        svg: { type: "boolean", description: "Also as svg (for ai, eps, svg, pdf)" },
        name: { type: "string", description: "Name for the finished files, without extension" },
        give: { type: "boolean", description: "After you have looked at the result of step 2 and it is right" },
      },
      required: ["file"],
    },
    maxResultChars: 11_000,
    preview: (a) => (a.give && !Array.isArray(a.changes) ? "give" : Array.isArray(a.changes) ? a.changes.map((c) => str(obj(c).now, 40) || str(obj(c).color, 9)).filter(Boolean).join(" · ").slice(0, 80) : undefined),
    async run(args, ctx) {
      const { box, fresh } = await start(o, ctx);
      const from = str(args.file, 4_000);
      const said: string[] = [];
      const dir = `design_${key(from)}`;
      const changes = (Array.isArray(args.changes) ? args.changes : []).slice(0, 16).map(obj);
      if (args.give === true && !changes.length) {
        const out = fresh ? null : await giveMade(box, dir, said, o, ctx);
        if (out) return answer(said, out);
      }
      let source = fresh ? "" : /FILE (\S.*)/.exec((await runInWorkshop(box, `cat ${dir}/source.txt 2>/dev/null`, ctx.signal)).out)?.[1] ?? "";
      if (!source) {
        const bytes = await bring(from, o, ctx);
        const as = `source.${kindOf(bytes, from)}`;
        await box.writeFiles([{ path: `${WORK}/${dir}/${as}`, content: bytes }], { signal: ctx.signal });
        const r = await runInWorkshop(box, `cd ${dir} && design open ${as} | tee source.txt`, ctx.signal);
        source = /FILE (\S.*)/.exec(r.out)?.[1] ?? "";
        if (!source) throw new Error(r.out.slice(-400) || "This file couldn't be opened.");
      }
      const psd = /\.psd$/i.test(source);
      if (!changes.length && args.give === true) {
        // Nothing changed: the same design in the other formats.
        const name = fileName(args.name, "design");
        const paper = PAPER.test(str(args.paper, 12)) ? str(args.paper, 12) : "keep";
        const files = [`${name}.png`, `${name}.pdf`, ...(args.svg === true && !psd ? [`${name}.svg`] : [])];
        const r = await runInWorkshop(box, `cd ${dir} && design export ${quote(source)} --size ${paper} ${files.map((f) => `-o ${quote(f)}`).join(" ")} && printf '%s\\n' ${files.map(quote).join(" ")} > made.txt`, ctx.signal);
        if (r.code !== 0) throw new Error(r.out.slice(-400) || "This file couldn't be converted.");
        said.push("No `changes` were sent, so this is the ORIGINAL design, only converted. If the user wanted something changed, it is not done yet: say so or send `changes`.");
        const out = await giveMade(box, dir, said, o, ctx);
        return answer(said, out, await look(box, [`${dir}/${name}.png`], [], ctx));
      }
      if (!changes.length) {
        const r = await runInWorkshop(box, `cd ${dir} && ${psd ? "psd" : "design"} info ${quote(source)}`, ctx.signal);
        if (r.code !== 0) throw new Error(r.out.slice(-500) || "This file couldn't be opened.");
        said.push(r.out, psd ? "Next: the same `file` with `changes` (n = the layer's number)." : "Next: the same `file` with `changes` (n = the line's number). Read the old words from the picture yourself: machine reading of handwriting fonts is often wrong.");
        return answer(said, null, await look(box, [`${dir}/preview.png`], said, ctx));
      }
      const name = fileName(args.name, "design");
      const paper = PAPER.test(str(args.paper, 12)) ? str(args.paper, 12) : "";
      const scale = Number(args.scale) > 0.2 && Number(args.scale) < 4 ? Number(args.scale) : 0;
      const font = str(args.font, 60);
      const pictures: string[] = [];
      for (const [i, c] of changes.entries()) {
        const n = Math.round(Number(c.n));
        if (!(n > 0 && n < 400) && !(c.image && c.box)) throw new Error("Every change needs `n`: the number from step 1.");
        if (c.color && !HEX.test(str(c.color, 9))) throw new Error(`"${str(c.color, 20)}" is not a colour. Write it like #1a2b3c.`);
        if (!c.image) continue;
        const bytes = await bring(str(c.image, 400), o, ctx);
        const kind = kindOf(bytes, "");
        if (!/^(png|jpg|webp)$/.test(kind)) throw new Error("`image` must be a picture (png, jpg or webp).");
        pictures[i] = `${WORK}/${dir}/put${i}.${kind}`;
        await box.writeFiles([{ path: pictures[i], content: bytes }], { signal: ctx.signal });
      }
      const steps = [`cd ${dir}`, ": > made.txt"];
      if (psd) {
        const ops = changes.map((c, i) => ({
          n: Math.round(Number(c.n)),
          ...(str(c.was, 300) ? { was: str(c.was, 300) } : {}),
          ...(str(c.now, 600) ? { now: str(c.now, 600), ...(font ? { font } : {}), ...(scale ? { scale } : {}) } : {}),
          ...(c.color ? { color: str(c.color, 9) } : {}),
          ...(c.hide === true ? { hide: true } : c.show === true ? { show: true } : {}),
          ...(pictures[i] ? { image: pictures[i] } : {}),
          ...(Array.isArray(c.move) && c.move.length === 2 ? { move: c.move.map((v) => Math.max(-100, Math.min(100, Number(v) || 0))) } : {}),
          ...(!str(c.now, 600) && !c.color && !c.hide && !c.show && !c.image && !c.move && (font || scale) ? { ...(font ? { font } : {}), ...(scale ? { scale } : {}) } : {}),
        }));
        await box.writeFiles([{ path: `${WORK}/${dir}/ops.json`, content: JSON.stringify(ops) }], { signal: ctx.signal });
        steps.push(`psd edit ${quote(source)} --ops ops.json --name ${quote(name)}${paper ? ` --paper ${paper}` : ""}`);
      } else {
        const flags: string[] = [];
        const drop: number[] = [];
        for (const c of changes) {
          if (c.image) continue;
          const n = Math.round(Number(c.n));
          const was = str(c.was, 300).replace(/\s+/g, " ");
          const now = str(c.now, 300).replace(/\s+/g, " ") || (c.color && !c.hide ? was : "");
          if (c.color && !now && !c.hide) throw new Error("To change only the colour of a line, give `was` too.");
          if (!now) {
            // An empty change must not take something away by accident.
            if (c.hide !== true && !(typeof c.now === "string" && was)) throw new Error(`Say what to do with line ${n}: now, color or hide.`);
            drop.push(n);
            continue;
          }
          flags.push(`--set ${quote(`${n}=${now}`)}`);
          if (was) flags.push(`--old ${quote(`${n}=${was}`)}`);
          if (c.color) flags.push(`--tint ${quote(`${n}=#${str(c.color, 9).replace("#", "")}`)}`);
        }
        if (font) flags.push(`--font ${quote(font)}`);
        if (scale) flags.push(`--scale ${scale}`);
        if (["left", "center", "right"].includes(String(args.align))) flags.push(`--align ${args.align}`);
        const keep = str(args.paper, 8).toLowerCase() === "keep";
        const files = [`${name}.png`, `${name}.pdf`, ...(args.svg === true ? [`${name}.svg`] : [])];
        const outs = `${files.map((f) => `-o ${quote(f)}`).join(" ")}${keep ? "" : ` --print ${paper || "A4"}`}`;
        const put = changes.flatMap((c, i) => {
          const b = Array.isArray(c.box) ? c.box.map(Number) : [];
          if (!pictures[i]) return [];
          if (b.length !== 4 || !b.every((v) => v >= 0 && v <= 100)) throw new Error("A picture on this kind of file needs `box`: left, top, right, bottom in percent of the page.");
          return [{ b, file: pictures[i] }];
        });
        let now = quote(source);
        // Pictures go in first, so the words are checked on the finished page.
        for (const [i, p] of put.entries()) {
          const last = i === put.length - 1 && !flags.length && !drop.length;
          const next = `with${i}.${/\.(png|jpe?g|webp)$/i.test(source) ? "png" : "pdf"}`;
          steps.push(`design place ${now} --box ${p.b.join(",")} --image ${quote(p.file)} ${last ? outs : `-o ${next}`}`);
          now = next;
        }
        if (flags.some((f) => f.startsWith("--set"))) steps.push(`design replace ${now} ${flags.join(" ")} ${drop.map((n) => `--drop ${n}`).join(" ")} ${outs}`);
        else if (drop.length) steps.push(`design erase ${now} ${drop.map((n) => `--line ${n}`).join(" ")} ${outs}`);
        steps.push(`printf '%s\\n' ${files.map(quote).join(" ")} > made.txt`);
      }
      const r = await runInWorkshop(box, steps.join(" && "), ctx.signal);
      said.push(r.out);
      const ok = r.code === 0;
      // Asked to hand over in the same call: the program's own check has passed, so the user really gets it.
      const out = ok && args.give === true ? await giveMade(box, dir, said, o, ctx) : null;
      said.push(
        ok
          ? out ? HANDED : `${NOT_YET} Look at both pictures: right words, right place, like the original? Then call again with the same \`file\` and give: true (no changes). Otherwise send all \`changes\` again with font, scale or align.`
          : "Nothing was saved. Read the reason, correct `changes` (or font, scale, align) and send them again. Never tell the user it is done.",
      );
      return answer(said, out, await look(box, ok ? [`${dir}/after.png`, `${dir}/full.png`] : r.out.includes("NOT SAVED") ? [`${dir}/after.png`] : [], [], ctx), out ? null : ok ? NOT_GIVEN : NOT_MADE);
    },
  };
}

/** New designs from one description: every format comes from the same page, and is opened again in a second program. */
export function makeDesignTool(o: Shared): Tool {
  return {
    name: "make_design",
    description:
      "Make a new design as real, editable files: psd with layers, pdf and svg for Illustrator, png. Certificates, business cards, posters, flyers, posts, invitations, invoices, or your own page. Quickest and best looking: a `template` with `fields`, in a `style` and `colors` that suit the subject (not the same look every time). Only what the user told you goes on it: never add offers, gifts, discounts, prices, branches or promises they didn't mention. The program checks that every text fits, can be read and doesn't overlap, and that all files look the same; then you look at it and give it.",
    parameters: {
      type: "object",
      properties: {
        template: { type: "string", enum: ["certificate", "business_card", "poster", "flyer", "social_post", "invitation", "invoice"] },
        style: { type: "integer", enum: [1, 2, 3], description: "certificate: 1 classic frame, 2 modern dark and gold. business_card: 1 light, 2 dark. poster/flyer/social_post: 1 dark and bold (offers, tech), 2 light and elegant (culture, crafts, food), 3 the photo fills the page, or playful shapes without one. invitation: 1 cream and gold, 2 dark red and gold, 3 garden green. invoice: 1 coloured top, 2 plain." },
        paper: { type: "string", enum: ["A3", "A4", "A5", "A6", "Letter"], description: "poster (A3 unless given) and flyer (A5 unless given): exactly the size the user named" },
        fields: {
          type: "object",
          description:
            "The words, in the language of the design (arabic layouts turn right-to-left by themselves). certificate: name, title, subtitle, presented, body, date, signer, signer_title, organization. business_card: name, role, company, phone, email, website, address, mark (1-2 letters). invitation (wedding, party, opening; 150x210 mm): title (the names), kicker, intro, date, time, place, address, closing. poster/flyer/social_post: kicker, title, subtitle, details (list), date, place, cta, contact. invoice: company, company_info, client, client_info, number, date, due, currency, items [{name, qty, price}], discount, tax_percent, notes (sums are worked out). Use only facts the user gave; leave the others out.",
        },
        colors: { type: "object", properties: { main: { type: "string" }, accent: { type: "string" }, background: { type: "string" } }, description: "#rrggbb, only to change the template's colours" },
        logo: { type: "string", description: "Id of a picture (upload_…, img_…)" },
        photo: { type: "string", description: "Id of a picture for poster, flyer or social_post (img_… from generate_image is fine; a photo without words on it)" },
        width: { type: "number", description: "Only for your own page (no template)" },
        height: { type: "number" },
        unit: { type: "string", enum: ["mm", "px"], description: "mm for print, px for screens" },
        background: { type: "string", description: "#rrggbb" },
        layers: {
          type: "array",
          maxItems: 60,
          description: "Only for your own page, or extra parts on a template; from back to front, in the page's unit.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              type: { type: "string", enum: ["text", "rect", "ellipse", "line", "path", "image"] },
              x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" },
              text: { type: "string" },
              font: { type: "string", description: "e.g. Montserrat Bold, Playfair Display, Great Vibes, Cairo Bold, Amiri" },
              size: { type: "number", description: "Points (px on a px page). Made smaller by itself if the text doesn't fit its box." },
              color: { type: "string" },
              align: { type: "string", enum: ["left", "center", "right"] },
              fill: { description: "#rrggbb, or a list of two for a gradient" },
              stroke: { type: "string" }, strokeWidth: { type: "number" }, radius: { type: "number" }, opacity: { type: "number" },
              d: { type: "string", description: "path: svg path" },
              image: { type: "string", description: "image: id of the picture" },
            },
            required: ["type", "x", "y"],
          },
        },
        adjust: { type: "array", maxItems: 30, items: { type: "object" }, description: 'Change single parts of the design you just made: [{"id": "title", "size": 40, "color": "#…", "y": 60, "text": "…"}] or {"id": "…", "remove": true}. Send only what changes (adjust, or also colors, style, fields, formats); the rest stays, also in a later message of this chat.' },
        formats: { type: "array", items: { type: "string", enum: ["psd", "pdf", "svg", "png"] }, description: "What the user asked for; default png and pdf. Add psd or svg when they want to edit it in Photoshop or Illustrator." },
        name: { type: "string", description: "Name for the files, without extension" },
        give: { type: "boolean", description: "After you have looked at the result and it is right (alone, nothing else needed)" },
      },
    },
    maxResultChars: 9_000,
    preview: (a) => (a.template ? String(a.template) : a.give ? "give" : Array.isArray(a.adjust) ? "adjust" : undefined),
    async run(args, ctx) {
      const { box, fresh } = await start(o, ctx);
      const dir = "new_design";
      const said: string[] = [];
      const adjust = (Array.isArray(args.adjust) ? args.adjust : []).slice(0, 30).map(obj);
      const own = Array.isArray(args.layers) && args.layers.length > 0;
      // The description outlives the machine it was drawn on, so "make it green" works tomorrow too.
      const last = (await piDb<{ value?: MadeDesign } | null>("kv_get", { key: madeKey(o) }).catch(() => null))?.value ?? null;
      // The template named again without words means the design at hand, not an empty new one.
      const same = typeof args.template === "string" && args.template === last?.spec.template && !Object.keys(obj(args.fields)).length;
      const anew = (typeof args.template === "string" && !same) || (own && Number(args.width) > 0);
      const partly = adjust.length > 0 || own || ["fields", "colors", "style", "logo", "photo", "formats", "background", "paper"].some((k) => args[k] !== undefined);
      const kept = anew ? null : last;
      if (!anew && !kept) {
        throw new Error("There is no design of yours open here. A new one: `template` with `fields`. To change a file made earlier in this chat: change_design with its id (file_…).");
      }
      if (!anew && !partly) {
        if (args.give !== true) throw new Error("Say what to make (`template` with `fields`), or what to `adjust`.");
        const out = fresh ? null : await giveMade(box, dir, said, o, ctx);
        if (out) return answer(said, out);
        if (!fresh) throw new Error("There is no finished result yet: correct the design first.");
      }
      const formats = (Array.isArray(args.formats) ? args.formats : []).filter((f): f is string => ["psd", "pdf", "svg", "png"].includes(String(f)));
      const some = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).filter(([, x]) => x !== undefined && x !== null));
      const was: MadeDesign = kept ?? { spec: {}, adjust: [], formats: ["png", "pdf"], name: "design" };
      // A new design without colours of its own wears the user's.
      const brand = anew && args.template && !Object.keys(some(args.colors)).length ? (await (await import("./kit")).brandOf(o.uid)) : null;
      if (brand?.colors?.main) said.push("The colours of the user's saved brand were used. (Their logo can go on it: logo: \"brand\", or \"brand_dark\" on a dark page.)");
      const spec: Record<string, unknown> = anew
        ? args.template
          ? { template: String(args.template), style: styleOf(args.style), ...(PAPERS.has(String(args.paper)) ? { paper: args.paper } : {}), fields: some(args.fields), colors: brand?.colors?.main ? { ...brand.colors } : some(args.colors) }
          : { width: Number(args.width), height: Number(args.height), unit: args.unit === "px" ? "px" : "mm" }
        : {
            ...was.spec,
            ...(args.style ? { style: styleOf(args.style) } : {}),
            ...(PAPERS.has(String(args.paper)) ? { paper: args.paper } : {}),
            ...(args.fields ? { fields: { ...obj(was.spec.fields), ...some(args.fields) } } : {}),
            ...(args.colors ? { colors: { ...obj(was.spec.colors), ...some(args.colors) } } : {}),
          };
      if (args.background && !spec.template) spec.background = str(args.background, 9);
      for (const k of ["logo", "photo"] as const) if (args[k]) spec[k] = str(args[k], 400);
      // Templates darken a photo under the words: the coloured logo would be lost there.
      if (spec.logo === "brand" && spec.photo) spec.logo = "brand_dark";
      if (own) spec.layers = (args.layers as unknown[]).slice(0, 60).map(obj);
      const now: MadeDesign = { spec, adjust: anew ? adjust : [...was.adjust, ...adjust].slice(-120), formats: formats.length ? [...new Set(["png", ...formats])] : was.formats, name: str(args.name, 60) ? fileName(args.name, "design") : was.name };
      // Pictures travel by id and become files next to the page.
      const files = new Map<string, string>();
      const picture = async (v: unknown): Promise<string> => {
        const id = str(v, 400);
        const known = files.get(id);
        if (known) return known;
        const bytes = await bring(id, o, ctx);
        const kind = kindOf(bytes, "");
        if (!/^(png|jpg|webp)$/.test(kind)) throw new Error("Pictures must be png, jpg or webp.");
        const path = `${WORK}/${dir}/pic_${key(id)}.${kind}`;
        await box.writeFiles([{ path, content: bytes }], { signal: ctx.signal });
        files.set(id, path);
        return path;
      };
      const drawn = async (l: Record<string, unknown>) => {
        const rest = { ...l };
        delete rest.file;
        delete rest.image;
        return l.image ? { ...rest, file: await picture(l.image) } : rest;
      };
      const each = async (ls: unknown) => {
        const out: Record<string, unknown>[] = [];
        for (const l of Array.isArray(ls) ? ls : []) out.push(await drawn(obj(l)));
        return out;
      };
      const page = {
        ...spec,
        ...(spec.logo ? { logo: await picture(spec.logo) } : {}),
        ...(spec.photo ? { photo: await picture(spec.photo) } : {}),
        ...(spec.layers ? { layers: await each(spec.layers) } : {}),
        adjust: await each(now.adjust),
      };
      await box.writeFiles([{ path: `${WORK}/${dir}/in.json`, content: JSON.stringify(page) }], { signal: ctx.signal });
      const r = await runInWorkshop(box, `cd ${dir} && : > made.txt && make build in.json --name ${quote(now.name)} --formats ${now.formats.join(",")}`, ctx.signal);
      said.push(r.out);
      const ok = r.code === 0;
      // Kept once the page could be drawn: then the next correction builds on this one.
      if (/"layers": \[/.test(r.out) && JSON.stringify(now).length < 60_000) await piDb("kv_put", { key: madeKey(o), value: now }).catch(() => undefined);
      const out = ok && args.give === true ? await giveMade(box, dir, said, o, ctx) : null;
      said.push(
        ok
          ? out ? HANDED : `${NOT_YET} Look at the picture like a strict designer: spelling, balance, nothing missing or invented. Right → call again with only give: true. Something to improve → send only what changes (\`adjust\` with the parts' ids, \`colors\`, \`style\`, \`fields\`).`
          : "Nothing was saved. Correct exactly what is named, with `adjust` (ids are listed) or `fields`. Never tell the user it is done.",
      );
      return answer(said, out, await look(box, r.out.includes("full.png") ? [`${dir}/full.png`] : [], [], ctx), out ? null : ok ? NOT_GIVEN : NOT_MADE);
    },
  };
}

interface MadeDesign {
  spec: Record<string, unknown>;
  adjust: Record<string, unknown>[];
  formats: string[];
  name: string;
}
const madeKey = (o: Shared) => `mk:${createHash("sha256").update(`${o.uid}:${o.chat}`).digest("hex").slice(0, 40)}`;

/** For the print shop: cmyk, bleed, trim marks, fonts inside. One call. */
export function printReadyTool(o: Shared): Tool {
  return {
    name: "print_ready",
    description: "Turn a finished design into a file for a print shop (press): CMYK colours, bleed, trim box, fonts inside, crop marks if wanted. One call; it is checked and given to the user. Only when a print shop, CMYK, bleed or crop marks are mentioned: for printing at home the normal pdf is right.",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "The finished design: file_… (pdf, svg or psd are best), up_… or img_…. Leave out for the design made with make_design in this chat." },
        width: { type: "number", description: "Final size after cutting, in mm (business card 90, A4 210)" },
        height: { type: "number" },
        bleed: { type: "number", description: "mm on each side, default 3" },
        marks: { type: "boolean", description: "Crop marks" },
        name: { type: "string" },
      },
      required: ["width", "height"],
    },
    maxResultChars: 3_000,
    preview: (a) => `${Number(a.width) || ""}×${Number(a.height) || ""} mm`,
    async run(args, ctx) {
      const [w, h] = [Number(args.width), Number(args.height)];
      if (!(w >= 20 && h >= 20 && w <= 1300 && h <= 1300)) throw new Error("`width` and `height` are the final size in mm, e.g. 90 and 50.");
      const { box } = await start(o, ctx);
      const said: string[] = [];
      // Without a file: the design just made here, or the newest file of this chat.
      let bytes: Buffer | null = null;
      let from = str(args.file, 4_000);
      if (!from) {
        bytes = await box.readFileToBuffer({ path: "new_design/master.svg", cwd: WORK }, { signal: ctx.signal }).catch(() => null);
        if (bytes?.length) from = "new_design/master.svg";
        else from = [...o.files.keys()].at(-1) ?? "";
        if (!from) throw new Error("Which design? Give its id (file_…).");
      }
      const dir = `print_${key(from)}`;
      if (!bytes?.length) bytes = await bring(from, o, ctx);
      const as = `source.${kindOf(bytes, from)}`;
      await box.writeFiles([{ path: `${WORK}/${dir}/${as}`, content: bytes }], { signal: ctx.signal });
      const bleed = args.bleed === undefined ? 3 : Math.max(0, Math.min(20, Number(args.bleed) || 0));
      const r = await runInWorkshop(box, `cd ${dir} && : > made.txt && make press ${as} --size ${w}x${h} --bleed ${bleed}${args.marks === true ? " --marks" : ""} -o ${quote(`${fileName(args.name, "print")}.pdf`)}`, ctx.signal);
      said.push(r.out);
      const out = r.code === 0 ? await giveMade(box, dir, said, o, ctx) : null;
      said.push(out ? "The user has it now. Tell them size, bleed and any note above in one or two lines." : "Nothing was saved. Read the reason; ask the user if it is their choice (such as the size).");
      return answer(said, out, r.code === 0 ? await look(box, [`${dir}/full.png`], [], ctx) : []);
    },
  };
}

/** What was done to a photo, kept so that "a bit more" starts from the original again. */
interface PhotoJob {
  from: string;
  objects: unknown;
  changes: unknown;
}
const jobKey = (o: Shared, id: string) => `ph:${createHash("sha256").update(`${o.uid}:${o.chat}:${id}`).digest("hex").slice(0, 40)}`;
async function keepJob(o: Shared, result: string | undefined, job: PhotoJob) {
  if (JSON.stringify(job).length > 20_000) return;
  await Promise.all([job.from, ...(result ? [result] : [])].map((id) => piDb("kv_put", { key: jobKey(o, id), value: job })));
}

/** Changing a real photo on its own pixels: cut out, move, take away, put behind… Nothing is drawn again. */
export function editPhotoTool(o: Shared): Tool {
  const nums = (d: string) => ({ type: "array", items: { type: "number" }, description: d });
  return {
    name: "edit_photo",
    description:
      "Change a real photo or picture with editing tools, like in Photoshop, on the original at its full size: move a thing (also behind or in front of another), take it away, copy, make it larger or smaller, recolour it, put another picture or logo in, cut out or replace the background, blur, light and colours, crop, straighten, rotate, resize. Everything not asked for stays the same pixel by pixel; NOTHING is generated. The first choice for every change to a photo. Step 1: only `file` (and `marked`, if the user attached a copy with red marks) → the photo with a percent grid. Step 2: `file` + `objects` + `changes` → done, checked, before/after shown to you. Step 3: `give: true`.",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Id of the photo to change (upload_…, img_…, up_…): the clean original, never the copy with marks on it. The same in every step." },
        marked: { type: "string", description: "Step 1 only: id of the copy or screenshot on which the user marked the place in red" },
        objects: {
          type: "array",
          maxItems: 8,
          description: "The things the changes are about, AND every thing that touches or partly covers them (a card in front of a phone's foot): naming it as an object of its own keeps it out of the cut. Each is cut out exactly by itself.",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Short English name, e.g. poster" },
              box: nums("[left, top, right, bottom] in percent, read from the grid, closely around the whole thing (its foot or stand too)"),
              points: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Only if the cut was wrong: [x, y] spots (percent) that belong to it" },
              not: { type: "array", items: { type: "array", items: { type: "number" } }, description: "Only if the cut was wrong: [x, y] spots that don't belong to it" },
              whole_box: { type: "boolean", description: "Take the plain rectangle, no cutting out (an area to blur, a flat sign)" },
            },
            required: ["name", "box"],
          },
        },
        changes: {
          type: "array",
          maxItems: 12,
          description: "In order, all counted from the original.",
          items: {
            type: "object",
            properties: {
              do: { type: "string", enum: ["move", "copy", "remove", "put", "recolor", "adjust", "blur", "blur_background", "background", "crop", "rotate", "flip", "resize"] },
              what: { type: "string", description: "Name of the object (move, copy, remove, recolor, blur; adjust: leave out for the whole photo)" },
              right: { type: "number", description: "move/copy: percent of the photo's width, minus = left. 'A little' is about 3 to 6." },
              down: { type: "number", description: "move/copy: percent of the height, minus = up" },
              scale: { type: "number", description: "move/copy: 1.2 = 20% larger" },
              behind: { type: "array", items: { type: "string" }, description: "move/copy/put: names of objects that stay in front of it" },
              image: { type: "string", description: "put/background: id of the other picture" },
              box: nums("put/crop: [left, top, right, bottom] in percent"),
              fit: { type: "string", enum: ["contain", "cover", "stretch"] },
              color: { type: "string", description: "recolor/background: #rrggbb; background also: transparent" },
              keep: { type: "array", items: { type: "string" }, description: "background/blur_background: objects that stay as they are" },
              amount: { type: "number", description: "blur: 5 to 100" },
              light: { type: "number", description: "adjust, -100 to 100; natural is within 25" },
              contrast: { type: "number" }, saturation: { type: "number" }, warm: { type: "number" }, sharp: { type: "number" },
              degrees: { type: "number", description: "rotate: 90, 180, 270, or a few degrees to straighten" },
              width: { type: "number", description: "resize: pixels" },
            },
            required: ["do"],
          },
        },
        name: { type: "string", description: "File name without extension" },
        give: { type: "boolean", description: "After you have looked at before/after and it is right" },
      },
      required: ["file"],
    },
    maxResultChars: 6_000,
    preview: (a) => (Array.isArray(a.changes) ? a.changes.map((c) => [str(obj(c).do, 20), str(obj(c).what, 30)].filter(Boolean).join(" ")).join(" · ").slice(0, 80) : a.give ? "give" : undefined),
    async run(args, ctx) {
      const { box, fresh } = await start(o, ctx);
      const from = str(args.file, 400);
      const said: string[] = [];
      const dir = `photo_${key(from)}`;
      const changes = (Array.isArray(args.changes) ? args.changes : []).slice(0, 12).map(obj);
      if (args.give === true && !changes.length) {
        const out = fresh ? null : await giveMade(box, dir, said, o, ctx);
        if (!out) throw new Error("There is no finished result here (any more): send `file`, `objects` and `changes` again with give: true.");
        const asked = await box.readFileToBuffer({ path: `${dir}/asked.json`, cwd: WORK }, { signal: ctx.signal }).catch(() => null);
        if (asked) await keepJob(o, out.images[0]?.id, JSON.parse(String(asked)) as PhotoJob).catch(() => undefined);
        return answer(said, out);
      }
      // A follow-up starts from the photo itself with everything together: changing a changed one shows what was hidden and loses quality.
      const root = ctx.originals?.get(from) ?? from;
      const before = (await piDb<{ value?: PhotoJob } | null>("kv_get", { key: jobKey(o, root) }).catch(() => null))?.value ?? null;
      const again = before ? `Already done for the user: file "${before.from}", objects ${JSON.stringify(before.objects)}, changes ${JSON.stringify(before.changes)}.` : "";
      if (before && before.from !== root && !o.direct) {
        const there = await bring(before.from, o, ctx).then(() => true, () => false);
        if (there) {
          throw new Error(`This picture is a result of edit_photo. Never edit a result again: start from its original, with everything together. ${again} Now call edit_photo with file "${before.from}", the same objects (plus new ones) and ALL changes: the earlier ones with the new numbers ("a bit more to the right" = a larger \`right\` than before; "undo" = left out) and what is asked now.`);
        }
      }
      let source = fresh ? "" : (await runInWorkshop(box, `cat ${dir}/source.txt 2>/dev/null`, ctx.signal)).out.trim();
      if (!/^source\.(png|jpg|webp)$/.test(source)) {
        const bytes = await bring(from, o, ctx);
        const kind = kindOf(bytes, from);
        if (!/^(png|jpg|webp)$/.test(kind)) throw new Error("This isn't a photo. For design files use change_design.");
        source = `source.${kind}`;
        await box.writeFiles([{ path: `${WORK}/${dir}/${source}`, content: bytes }, { path: `${WORK}/${dir}/source.txt`, content: source }], { signal: ctx.signal });
      }
      const other = async (id: unknown, as: string) => {
        const bytes = await bring(str(id, 400), o, ctx);
        const kind = kindOf(bytes, "");
        if (!/^(png|jpg|webp)$/.test(kind)) throw new Error("Pictures must be png, jpg or webp.");
        await box.writeFiles([{ path: `${WORK}/${dir}/${as}.${kind}`, content: bytes }], { signal: ctx.signal });
        return `${as}.${kind}`;
      };
      if (!changes.length) {
        // Marks are read from the copy as it was sent; it doesn't need its full size.
        const marked = str(args.marked, 400) ? await other(args.marked, "marked") : "";
        const r = await runInWorkshop(box, `cd ${dir} && photo look ${source}${marked ? ` --marked ${marked}` : ""}`, ctx.signal);
        if (r.code !== 0) throw new Error(r.out.slice(-400) || "This photo couldn't be opened.");
        if (before) said.push(`${again} Unless the user wants something undone, send these changes again too (with new numbers where asked), together with the new ones.`);
        said.push(r.out, "Next: the same `file` with `objects` (boxes read from this grid; a red mark's box is only roughly right: draw your own closely around the thing itself) and `changes`. If something is to end up behind another thing, give that thing as an object too and name it in `behind`.");
        return answer(said, null, await look(box, [`${dir}/preview.png`], said, ctx));
      }
      const objects: Record<string, unknown> = {};
      for (const v of (Array.isArray(args.objects) ? args.objects : []).slice(0, 8).map(obj)) {
        const name = str(v.name, 40);
        if (!name) throw new Error("Every object needs a name and a box.");
        const mask = o.masks?.get(name);
        const file = `mask_${Object.keys(objects).length}.png`;
        if (mask) await box.writeFiles([{ path: `${WORK}/${dir}/${file}`, content: mask }], { signal: ctx.signal });
        objects[name] = { box: v.box, points: v.points, not: v.not, whole_box: v.whole_box === true, ...(mask ? { mask: file } : {}) };
      }
      const list = [];
      for (const [i, c] of changes.entries()) {
        const { saturation, image, ...rest } = c;
        list.push({ ...rest, ...(saturation !== undefined ? { color: saturation } : {}), ...(image ? { image: await other(image, `put${i}`) } : {}) });
      }
      const asked: PhotoJob = { from: root, objects: args.objects ?? [], changes };
      await box.writeFiles([{ path: `${WORK}/${dir}/job.json`, content: JSON.stringify({ objects, changes: list }) }, { path: `${WORK}/${dir}/asked.json`, content: JSON.stringify(asked) }], { signal: ctx.signal });
      const r = await runInWorkshop(box, `cd ${dir} && : > made.txt && photo edit ${source} job.json --name ${quote(fileName(args.name, "photo"))}`, ctx.signal);
      const ok = r.code === 0;
      said.push(r.out.slice(-3_000));
      const out = ok && args.give === true ? await giveMade(box, dir, said, o, ctx) : null;
      if (out) await keepJob(o, out.images[0]?.id, asked).catch(() => undefined);
      said.push(
        ok
          ? out ? HANDED : `${NOT_YET} Look closely: picked.png shows what was cut out in colour, compare.png before and after. Is it the right thing, whole, at the right place, with nothing left behind, and is no piece of a neighbour in the coloured area? (If so, add that neighbour as an object.) Then the same \`file\` with give: true. Otherwise send objects and changes again, corrected (box, points, not, numbers).`
          : "Nothing was saved. Read the reason, correct it and send again. Never tell the user it is done.",
      );
      return answer(said, out, await look(box, ok ? [`${dir}/compare.png`, ...(Object.keys(objects).length ? [`${dir}/picked.png`] : [])] : Object.keys(objects).length ? [`${dir}/picked.png`] : [], [], ctx), out ? null : ok ? NOT_GIVEN : NOT_MADE);
    },
  };
}

/**
 * The image model always draws a new, smaller picture of everything. Here only the part that was to change is taken
 * from it and put on the original; if that isn't possible the reply has to say that the whole picture is new.
 */
export function editOnOriginal(base: Tool, o: Shared): Tool {
  const p = base.parameters as { properties: Record<string, unknown> };
  return {
    ...base,
    description:
      "AI drawing on a picture: only for what editing tools can't do because something new must be invented (add a thing that is in no picture, change clothes or a face's expression, another season or art style, remove something so large that its background must be invented). NOT for moving, removing, resizing, recolouring, cropping, light, background or blur: that is edit_photo, on the original pixels. Only the changed part is put on the original; the rest stays as it is. Costs one of the user's daily images. Ids: upload_… for attached images, img_… for images you made. If the user marked an area in red: image_ids = [the original's id], marked_id = the attached copy.",
    parameters: {
      ...base.parameters,
      properties: {
        ...p.properties,
        aspect_ratio: { ...(p.properties.aspect_ratio as object), description: "Only if the user asks for another shape; leave it out otherwise." },
        area: { type: "array", items: { type: "number" }, description: "Where the change is: [left, top, right, bottom] in percent of the picture, generously. Always give it unless `whole`." },
        whole: { type: "boolean", description: "true only if the user wants the ENTIRE picture different (art style, day to night, a new scene): then all of it is drawn anew" },
      },
    },
    async run(args, ctx) {
      const { area, whole, ...rest } = args;
      const r = await base.run(rest, ctx);
      const first = Array.isArray(args.image_ids) ? str(args.image_ids[0], 400) : "";
      const image = r.images?.[0];
      if (!image || r.images!.length !== 1 || image.design) return r;
      const anew = `The WHOLE picture was drawn again by AI (${image.width}×${image.height}), so small things everywhere may differ from the original. Say this to the user in plain words; never say "the rest is unchanged".`;
      const all = (more = ""): typeof r => ({ ...r, drawn: "all", text: `${r.text}\n${anew}${more}` });
      try {
        const [old, fresh] = await Promise.all([bring(first, o, ctx), bring("new", { ...o, files: new Map([["new", image.url]]) }, ctx)]);
        // Another shape than the original can't be put back on it (a shape is often given without need).
        if (args.aspect_ratio) {
          const sharp = (await import("sharp")).default;
          const m = await sharp(old).metadata();
          const turned = (m.orientation ?? 1) > 4;
          const shape = ((turned ? m.height : m.width) ?? 1) / ((turned ? m.width : m.height) ?? 1);
          if (Math.abs((image.width ?? 1) / (image.height ?? 1) / shape - 1) > 0.04) return all();
        }
        const { box } = await openWorkshop(o.uid, o.chat, o.later, ctx.signal);
        const [a, b] = [`old.${kindOf(old, "")}`, `new.${kindOf(fresh, "")}`];
        const dir = `patch_${key(image.id)}`;
        await box.writeFiles([{ path: `${WORK}/${dir}/${a}`, content: old }, { path: `${WORK}/${dir}/${b}`, content: fresh }], { signal: ctx.signal });
        const q = Array.isArray(area) && area.length === 4 && area.every((v) => typeof v === "number" && v >= 0 && v <= 100) ? ` --area ${area.join(",")}` : "";
        const out = a.endsWith(".png") ? "out.png" : "out.jpg";
        const done = await runInWorkshop(box, `cd ${dir} && photo patch ${a} ${b} -o ${out}${q}`, ctx.signal);
        const info = JSON.parse(/\{.*\}/.exec(done.out)?.[0] ?? "{}") as { saved?: string; untouched_percent?: number; changed_box?: number[]; why?: string };
        if (done.code !== 0 || !info.saved) return all(info.why ? ` (${info.why})` : "");
        // Models say `whole` too easily: what turns out to be a small change is put on the original all the same.
        if (whole === true && (info.untouched_percent ?? 0) < 85) return all();
        const bytes = await box.readFileToBuffer({ path: `${dir}/${out}`, cwd: WORK }, { signal: ctx.signal });
        if (!bytes?.length) return all();
        const kept = await keepPicture(bytes, image.prompt ?? "", ctx.signal, image.id);
        closeAfter(o, box);
        return {
          ...r,
          drawn: "part",
          images: [{ ...image, ...kept, prompt: image.prompt }],
          text: `Edited: ${image.id}, ${kept.width}×${kept.height}, shown to the user. Only the area ${JSON.stringify(info.changed_box)} (percent) was drawn by AI and put on the original; ${info.untouched_percent}% of the original is untouched. Look at it with view_image before you say it is right. The reply MUST say in a few words that this part is AI-made (بالذكاء الاصطناعي) and the rest is the original.`,
        };
      } catch (e) {
        if (ctx.signal?.aborted) throw e;
        console.error(JSON.stringify({ event: "patch_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
        return all();
      }
    },
  };
}

/** What a file is, from its first bytes (names from sites and phones are often wrong or missing). */
export function kindOf(b: Buffer, from: string): string {
  const h = b.subarray(0, 12).toString("latin1");
  if (h.startsWith("PK")) return "zip";
  if (h.startsWith("%PDF")) return "pdf";
  if (h.startsWith("%!PS") || h.startsWith("\xc5\xd0\xd3\xc6")) return "eps";
  if (h.startsWith("8BPS")) return "psd";
  if (h.startsWith("\x89PNG")) return "png";
  if (h.startsWith("\xff\xd8")) return "jpg";
  if (h.startsWith("RIFF")) return "webp";
  if (/<svg[\s>]/i.test(b.subarray(0, 4_000).toString("utf8"))) return "svg";
  const e = /\.([a-z0-9]{2,4})(?:$|[?#])/i.exec(from)?.[1]?.toLowerCase();
  throw new Error(`This isn't a design file that can be opened${e ? ` (${e})` : ""}. Bring the original: zip, ai, eps, svg, psd, pdf, png or jpg.`);
}

export async function bring(from: string, o: { uid: string; files: Map<string, string> }, ctx: ToolContext): Promise<Buffer> {
  const id: string = from;
  if (id.startsWith("brand")) {
    const logo = await (await import("./kit")).brandPicture(o.uid, id);
    if (logo) return logo;
  }
  if (isUploadId(id)) {
    const f = await originalOf(o.uid, id);
    if (!f) throw new Error("That uploaded file is no longer kept (files stay about a day). Ask the user to attach it again.");
    return Buffer.from(f.bytes);
  }
  // An attached photo: as it came from the phone, not the small copy made for looking at.
  const whole = ctx.originals?.get(from);
  if (whole) {
    const f = await originalOf(o.uid, whole).catch(() => null);
    if (f?.bytes.length) return Buffer.from(f.bytes);
  }
  const ref = ctx.imageRefs.get(from) ?? o.files.get(from);
  ctx.noteImageUse?.(from, "brought");
  const data = /^data:[^;,]+;base64,([\s\S]+)$/.exec(ref ?? "");
  if (data) return Buffer.from(data[1], "base64");
  const url = ref ?? (ctx.siteUrls?.has(from) ? from : null);
  if (!url) {
    throw new Error(
      from.startsWith("https://")
        ? "Only addresses that a connected site gave in this message can be opened. Ask the site for the download again, then copy its address exactly."
        : `There is no file "${from.slice(0, 60)}". Known here: ${[...ctx.imageRefs.keys(), ...o.files.keys()].join(", ") || "nothing yet"}.`,
    );
  }
  return Buffer.from((await safeFetch(url, { maxBytes: 80_000_000, timeoutMs: 90_000, signal: ctx.signal })).bytes);
}

export const WORKSHOP_GUIDE = `Design files, with three plain tools (don't write your own code for these):
- change_design: change a finished design (certificate, card, poster; psd, ai, eps, svg, pdf, picture, zip). file → file + changes → file + give.
- make_design: a new design as editable files. template + fields (style and colors that suit the subject) → look → give. To change it, also in a later message: only what changes (adjust, colors, style, fields, formats).
- make_logo: a logo (لوجو، شعار). name + symbols (+ mood, colors) → a sheet with up to four directions → pick + give. Also when a name has to go INTO a mark they already have: picture = its id.
- find_logo: the real logo of a company that exists, as svg and transparent png (black, white, any colour). To put any logo on a product or photo: find_logo (or their own) → generate_image of the plain thing WITHOUT any logo or letters, if there is no photo → edit_photo, put the logo on it. That one picture is the answer: no poster around it.
- brand_kit: the whole identity from the saved logo in one go; contact details of the brand. mockup: a logo or design on a mug, shirt, bag, phone, shop sign, cards, billboard. make_like: a new design in the style of one they like. photo_batch: watermark, one tone and sizes for many photos or a zip. product_ad: a product photo to clean shot, ads in three sizes and a video.
- print_ready: for a print shop (CMYK, bleed, crop marks), on a finished file.
- edit_photo: change a real photo with editing tools (move, remove, behind/in front, recolour, background, light, crop…). file (+ marked) → grid; objects + changes → before/after; give. If the thing to change is written words on a design → change_design instead.
How to work:
- Bring the best original there is: psd, ai, eps, svg or zip before a picture.
- Another change later: \`file\` = the finished file of this chat by its id (file_…: psd first, then pdf or svg; img_… only if there is nothing else), with only the new changes. Within one reply, always the original with all changes together.
- "NOT SAVED" means it isn't good enough yet: correct exactly what is named and send again, at most 4 times. If it still fails, say so plainly and give nothing broken.
- Never invent facts (dates, phones, prices, names). Leave a field out, or ask once if the design makes no sense without it.
- Asked for .ai: Adobe's own format can't be written by other programs. Give pdf and svg: both open in Illustrator and can be edited there. Say it in one line.
- Never use edit_image or generate_image on a finished design: they redraw it and spoil its letters. generate_image only for a photo or drawing to put into a design.
- No plan (todo_write) for one design.
Handing over: look first, then give, once. The user sees pictures and download cards by themselves: never write links, ids or file names as links. Say in one to three short lines what you made or changed, any font note that matters, and what is still sample text. With a psd whose words changed: Photoshop asks to update text layers when it opens; they choose Update.

Everything else (documents, archives, converting, measuring): the workshop tool, bash and python in /work. Its commands: design info|erase|write|place|fonts|export FILE …, psd info FILE, make build|press; each explains itself with -h.`;

/** For every chat of the test edition: when the workshop is the right tool. */
export const WORKSHOP_NOTE = `\n\n# Exact work on files and designs
Tool group "workshop" works on real design files (psd, ai, eps, svg, pdf, zip): change_design to change words, colours, pictures or layers of a finished design; make_design for a new certificate, business card, poster, flyer, post, invoice or any page that should look designed and stay editable; brand_kit for a whole identity (هوية); mockup for "how does it look on a mug, shirt, shop"; make_like for "like this one" with a picture; photo_batch for the same thing on many photos; product_ad for a product photo to sell with; find_logo for the logo of a company that exists; make_logo for every NEW logo (لوجو، شعار، logo, brand mark), also for putting a name into an existing mark; print_ready for a print shop. A logo is never made with generate_image, image_add_text, make_design or studio. Use the original file, or the finished one by its id (file_…, img_…). A poster, card, invitation or designed post has words on it, so it is make_design, never generate_image alone (a picture from generate_image can go in as \`photo\`). generate_image makes a NEW picture from nothing: never for changing one.

# Pictures from the web, and being corrected
- "Pictures from the net", "real photos", "don't generate" (صور من النت، حقيقية، متولدهاش), or a presentation or document about real places, monuments, history, animals or people: find_images, one search for each slide in one call, BEFORE making the file; then create_pptx with image_id on each slide and a last slide of picture credits. You can bring pictures from the internet: never say you can't, never ask the user to download them, never offer generated ones instead. Asked again for pictures in an existing file: find_images, then edit_made_file.
- Told that a file or answer is wrong ("كله غلط", "مش ده اللي طلبته"): first suspect that you misread the request. Read their messages again word by word (a singular or an ordinal changes everything: "الأسرة الخامسة" is the Fifth Dynasty alone, not five dynasties; بس = only), say in one line what you had misread, and make it right at once. Don't defend the old version and don't ask them to list the mistakes.

# Changing a picture: two different things (this replaces what is said above about edit_image)
1. EDITING, the normal case. "Move, bring behind, take away, larger, another colour, lighter, crop, cut out, change the background, blur" → edit_photo (tool group workshop). It works on the original pixels at full size and draws nothing.
2. AI DRAWING, only when something must be invented that is in no picture ("add a hat", "make it winter", "as a cartoon") → edit_image. Only that part is put on the original.
If the user says no generating, no AI, or "with editing tools only": edit_image and generate_image are forbidden for that request, however hard it is; if edit_photo can't do it, say so honestly. If they complain that a picture came out as a new one, go back to their ORIGINAL (upload_… id) and use edit_photo; never go on with the redrawn one.
Never say "the rest is unchanged" unless the tool said so. Keep working on the exact item you showed: note its id, and never replace it with a similar one.`;
