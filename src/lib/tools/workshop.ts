/** The agent's hands in the workshop (see lib/server/workshop). Server only. */
import { createHash } from "node:crypto";
import type { Sandbox } from "@vercel/sandbox";
import type { ProducedFile, ProducedImage, Tool, ToolContext } from "@/lib/agent/types";
import { isUploadId } from "@/lib/uploadId";
import { storeMedia } from "@/lib/server/media";
import { safeFetch } from "@/lib/server/safeUrl";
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
const MAX_OUT = 24_000_000;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** A plain file name inside the work folder: no paths out of it, nothing hidden. */
export const inWork = (v: unknown): string | null => {
  const p = str(v, 200).replace(/^\/work\//, "").replace(/^\.\//, "");
  return p && !p.startsWith("/") && !p.split("/").some((x) => x === ".." || x.startsWith(".")) && /^[^\u0000-\u001f"'`$\\]+$/.test(p) ? p : null;
};

type Shared = { uid: string; chat: string; files: Map<string, string>; later: (work: () => Promise<unknown>) => void };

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

async function look(box: Sandbox, names: unknown[], said: string[], ctx: ToolContext): Promise<string[]> {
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
      said.push(`${f.name} is larger than 24 MB: make it smaller first.`);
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

const quote = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
const PAPER = /^(A3|A4|A5|Letter|\d{2,4}x\d{2,4})$/i;

/**
 * Changing words on a finished design in two or three plain steps, without writing commands: open (lines come back
 * numbered), change (checked by the program: it saves nothing if old letters stay visible), give.
 */
export function designTextTool(o: Shared): Tool {
  return {
    name: "change_design_text",
    description:
      "Change words on a finished design (certificate, card, poster, invoice; zip, ai, eps, svg, psd, pdf, png, jpg) and keep everything else as it is. Step 1: only `file` → the lines of text come back numbered, with a picture. Step 2: same `file` + `changes` → font, size, colour and place are matched, the result is checked and shown to you. Step 3: `give: true` → the user gets a picture and a pdf. Use this before anything else for such requests.",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "The original: an id (img_…, upload_…, up_…, file_…) or the download address exactly as a connected site gave it. The same value in every step." },
        changes: {
          type: "array",
          maxItems: 12,
          description: "All changes together, always counted from the original.",
          items: {
            type: "object",
            properties: {
              line: { type: "integer", description: "Its blue number in the picture" },
              was: { type: "string", description: "What is written there now, letter by letter, as you see it in the picture (the font is matched from it)" },
              now: { type: "string", description: "The new words. Empty: only take the old ones away." },
            },
            required: ["line", "was", "now"],
          },
        },
        font: { type: "string", description: "Only if the matched font looked wrong" },
        scale: { type: "number", description: "Only if the new words looked too large or too small, e.g. 0.9" },
        align: { type: "string", enum: ["left", "center", "right"], description: "Only if they stood at the wrong side" },
        paper: { type: "string", description: "Paper for the pdf: A4 (default), A3, A5, Letter, or WIDTHxHEIGHT in mm" },
        name: { type: "string", description: "Name for the finished files, without extension" },
        give: { type: "boolean", description: "After you have looked at the result of step 2 and it is right" },
      },
      required: ["file"],
    },
    maxResultChars: 9_000,
    preview: (a) => (a.give ? "give" : Array.isArray(a.changes) ? a.changes.map((c) => str((c as { now?: unknown }).now, 40)).filter(Boolean).join(" · ").slice(0, 80) : undefined),
    async run(args, ctx) {
      if (!(await sharedLimit("workshop", o.uid, 120, 3_600_000)).ok) throw new Error("The workshop was used very often in the last hour. Finish with what you have.");
      const { box, fresh } = await openWorkshop(o.uid, o.chat, o.later, ctx.signal);
      const from = str(args.file, 4_000);
      const said: string[] = [];
      const key = createHash("sha256").update(from.split("?")[0]).digest("hex").slice(0, 10);
      const dir = `design_${key}`;
      const changes = (Array.isArray(args.changes) ? args.changes : []).slice(0, 12) as { line?: unknown; was?: unknown; now?: unknown }[];
      if (args.give === true && !changes.length) {
        if (fresh) throw new Error("The workshop was closed in between. Send `file` and `changes` once more, look, then give.");
        const made = (await runInWorkshop(box, `cat ${dir}/made.txt 2>/dev/null`, ctx.signal)).out.split("\n").map((x) => x.trim()).filter(Boolean);
        if (!made.length) throw new Error("There is no finished result yet: send `changes` first.");
        const { images, files } = await give(box, made.map((f) => `${dir}/${f}`), said, o, ctx);
        return { text: said.join("\n"), ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) };
      }
      const has = !fresh && (await runInWorkshop(box, `cat ${dir}/source.txt 2>/dev/null`, ctx.signal)).out;
      let source = has || "";
      if (!source) {
        const bytes = await bring(from, o, ctx);
        source = `source.${kindOf(bytes, from)}`;
        await box.writeFiles([{ path: `${WORK}/${dir}/${source}`, content: bytes }, { path: `${WORK}/${dir}/source.txt`, content: source }], { signal: ctx.signal });
      }
      if (!changes.length) {
        const r = await runInWorkshop(box, `cd ${dir} && design info ${source}`, ctx.signal);
        if (r.code !== 0) throw new Error(r.out.slice(-500) || "This file couldn't be opened.");
        said.push(r.out, "Next: the same `file` with `changes`. Read the old words from the picture yourself: machine reading of handwriting fonts is often wrong.");
        return { text: said.join("\n"), viewImages: await look(box, [`${dir}/preview.png`], said, ctx) };
      }
      const flags: string[] = [];
      const gone: string[] = [];
      for (const c of changes) {
        const n = Math.round(Number(c.line));
        const now = str(c.now, 300).replace(/\s+/g, " ");
        if (!(n > 0 && n < 200)) throw new Error("Every change needs `line`: the blue number from step 1.");
        if (!now) gone.push(`--line ${n}`);
        else {
          flags.push(`--set ${quote(`${n}=${now}`)}`);
          const was = str(c.was, 300).replace(/\s+/g, " ");
          if (was) flags.push(`--old ${quote(`${n}=${was}`)}`);
        }
      }
      const more = [
        str(args.font, 60) ? `--font ${quote(str(args.font, 60))}` : "",
        Number(args.scale) > 0.2 && Number(args.scale) < 4 ? `--scale ${Number(args.scale)}` : "",
        ["left", "center", "right"].includes(String(args.align)) ? `--align ${args.align}` : "",
      ].join(" ");
      const paper = PAPER.test(str(args.paper, 12)) ? str(args.paper, 12) : "A4";
      const name = (inWork(args.name) ?? "design").split("/").at(-1)!.replace(/\.\w{2,4}$/, "").slice(0, 60) || "design";
      const outs = `-o ${quote(`${name}.pdf`)} -o ${quote(`${name}.png`)} --print ${paper}`;
      const steps = [`cd ${dir}`, `: > made.txt`];
      if (flags.length) steps.push(`design replace ${source} ${flags.join(" ")} ${gone.map((g) => g.replace("--line", "--drop")).join(" ")} ${more} ${outs}`);
      else steps.push(`design erase ${source} ${gone.join(" ")} ${outs}`);
      steps.push(`printf '%s\\n' ${quote(`${name}.png`)} ${quote(`${name}.pdf`)} > made.txt`);
      const r = await runInWorkshop(box, steps.join(" && "), ctx.signal);
      said.push(r.out);
      // Asked to hand over in the same call: the program's own check has passed, so the user really gets it.
      const handed = r.code === 0 && args.give === true ? await give(box, [`${dir}/${name}.png`, `${dir}/${name}.pdf`], said, o, ctx) : { images: [], files: [] };
      said.push(
        r.code === 0
          ? handed.files.length
            ? "The user has it now. Look at both pictures; only if something is wrong, send all `changes` again with font, scale or align, and give: true."
            : "THE USER HAS NOTHING YET. Look at both pictures: right words, right place, like the original? Then call again with the same `file` and give: true (no changes). Otherwise send all `changes` again with font, scale or align."
          : "Nothing was saved. Read the reason, correct `changes` (or font, scale, align) and send them again. Never give the user a result with old letters showing.",
      );
      const { images, files } = handed;
      return { text: said.join("\n"), ...(images.length ? { images } : {}), ...(files.length ? { files } : {}), viewImages: await look(box, r.code === 0 ? [`${dir}/after.png`, `${dir}/full.png`] : r.out.includes("NOT SAVED") ? [`${dir}/after.png`] : [], said, ctx) };
    },
  };
}

/** What a file is, from its first bytes (names from sites and phones are often wrong or missing). */
function kindOf(b: Buffer, from: string): string {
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

async function bring(from: string, o: { uid: string; files: Map<string, string> }, ctx: ToolContext): Promise<Buffer> {
  const id: string = from;
  if (isUploadId(id)) {
    const f = await originalOf(o.uid, id);
    if (!f) throw new Error("That uploaded file is no longer kept (files stay about a day). Ask the user to attach it again.");
    return Buffer.from(f.bytes);
  }
  const ref = ctx.imageRefs.get(from) ?? o.files.get(from);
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

export const WORKSHOP_GUIDE = `To change words on a finished design (a name on a certificate, a date, a price): change_design_text, always. Three calls: file → file + changes → file + give. It matches the font and checks itself; don't do this with your own code.
- Bring the best original there is: the download from the site (zip, ai, eps, svg) before a picture.
- Another change later: \`file\` = the finished pdf of this chat (file_…; or img_… if there is only a picture), with only the new changes. Within one reply, always the original with all changes together.
- In step 2 write in \`was\` exactly what you read in the picture.
- "NOT SAVED" means it isn't good enough yet: correct and send again, at most 4 times. If it still fails, say so plainly and give nothing broken.

Everything else (logos, erasing, converting, documents, archives, checking): the workshop tool. Its command \`design\`:
- design info FILE → lines of text with numbers, and preview.png
- design erase FILE --line N -o OUT ; design write FILE -o OUT --box L,T,R,B --text … --font … ; design place FILE -o OUT --box L,T,R,B --image logo.png (boxes in percent of the page)
- design fonts FILE --line N --old "TEXT" ; design export FILE -o OUT.pdf --size A4 → full page for print, no white margins
Several edits: use the OUT of one as the FILE of the next, as pdf (stays vector).

Handing over: look first; give one picture of the final result (never drafts), and for print the pdf. The user sees pictures and download cards by themselves: never write links, ids or file names as links. Say in one or two short lines what you changed and what is still sample text.
- Letters of a script font that touch a line under them are normal; mention it only if it looks wrong.
- A file made in this chat is opened again by its id, never from memory and never by finding a similar one.
- Never use edit_image or generate_image on a finished design: they redraw it and spoil its letters.
- A plan (todo_write) isn't needed for changing words on one design.`;

/** For every chat of the test edition: when the workshop is the right tool. */
export const WORKSHOP_NOTE = `\n\n# Exact work on files and designs
To change something in a finished design or file (a name on a certificate, a price on a poster, a date, a logo), make it print-ready, convert it, or take a zip/ai/eps/psd apart: tool group "workshop" (change_design_text for words), on the original file, or on the finished one by its id (file_…, img_…). edit_image and generate_image redraw the whole picture, so only use them for photos or when a new picture is wanted. Keep working on the exact item you showed: note its id, and never replace it with a similar one.`;
