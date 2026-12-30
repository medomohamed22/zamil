/** The agent's hands in the workshop (see lib/server/workshop). Server only. */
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

export function workshopTool(o: { uid: string; chat: string; files: Map<string, string>; later: (work: () => Promise<unknown>) => void }): Tool {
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
      const read = async (v: unknown) => {
        const name = inWork(v);
        const bytes = name ? await box.readFileToBuffer({ path: name, cwd: WORK }, { signal: ctx.signal }).catch(() => null) : null;
        if (!name || !bytes?.length) {
          said.push(`There is no file ${str(v, 80)} in /work.`);
          return null;
        }
        return { name, bytes };
      };
      const viewImages: string[] = [];
      for (const v of (Array.isArray(args.look) ? args.look : []).slice(0, 2)) {
        const f = await read(v);
        if (!f) continue;
        const sharp = (await import("sharp")).default;
        const small = await sharp(f.bytes).resize({ width: 1500, height: 1500, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 88 }).toBuffer().catch(() => null);
        if (small) viewImages.push(`data:image/jpeg;base64,${small.toString("base64")}`);
        else said.push(`${f.name} isn't a picture that can be looked at.`);
      }
      const images: ProducedImage[] = [];
      const files: ProducedFile[] = [];
      // A failed run gives nothing: half-made files must not reach the user.
      for (const v of (r.code === 0 && Array.isArray(args.give) ? args.give : []).slice(0, 6)) {
        const f = await read(v);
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
      return { text: said.join("\n"), ...(viewImages.length ? { viewImages } : {}), ...(images.length ? { images } : {}), ...(files.length ? { files } : {}) };
    },
  };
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

export const WORKSHOP_GUIDE = `Work the way a careful designer does: open the real file, change only what was asked, look, fix, hand over.
The command \`design\` makes exact edits; use it before writing your own code:
- design info FILE → what is in it, and preview.png with a percent grid (always look at it before choosing a box)
- design replace FILE -o OUT --box L,T,R,B --old "TEXT THERE NOW" --text "NEW TEXT" → finds the letters inside the box, matches font, size, colour and baseline by itself, and touches nothing else. Box in percent, drawn loosely around the text but not over other shapes. Options: --font, --color, --align, --scale
- design erase FILE -o OUT --box … ; design write FILE -o OUT --box … --text … --font … ; design place FILE -o OUT --box … --image logo.png
- design fonts FILE --box … --old "TEXT" → closest fonts; design export FILE -o OUT.pdf --size A4 → ready for print. It fills the whole page, as print should: no white margins. Only if the note says something important would be cut, use --fit contain
Several edits: use the OUT of one as the FILE of the next, as pdf (stays vector). FILE can be pdf, ai, eps, svg, png, jpg; a psd: open it with psd-tools or convert it first.
Order of work:
1. Bring the best original there is: the vector file (ai, eps, svg, pdf) before a picture, a picture before a preview. Downloads are often a zip: unzip it and list what is inside.
2. design info, and look: ["preview.png"].
3. Edit, then look: ["after.png", "full.png"]. Compare honestly: right words, right place, same style, nothing else changed. Wrong? Choose another box, --font or --scale, and look again.
4. Look first, and give only then: one picture of the final result (never drafts), and for print the pdf made with design export. The user sees pictures and download cards by themselves: never write links, ids or file names as links. Say in one or two short lines what you changed and what is still sample text.
- Letters of a script font that touch a line under them are normal; mention it only if it looks wrong.
A file made in this chat is changed from the file itself (its file_… or img_… id), never from memory and never by finding a similar one.
Never use edit_image or generate_image on a finished design: they redraw it and spoil its letters.`;

/** For every chat of the test edition: when the workshop is the right tool. */
export const WORKSHOP_NOTE = `\n\n# Exact work on files and designs
To change something in a finished design or file (a name on a certificate, a price on a poster, a date, a logo), make it print-ready, convert it, or take a zip/ai/eps/psd apart: tool group "workshop", on the original file. edit_image and generate_image redraw the whole picture, so only use them for photos or when a new picture is wanted. Keep working on the exact item you showed: note its id, and never replace it with a similar one.`;
