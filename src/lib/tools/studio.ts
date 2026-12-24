/**
 * Zamil Studio: motion graphics, designs and 3D written as code, and cutting the user's own
 * video and sound. Everything is drawn and exported in the user's browser (public/studio), so
 * a film costs only the tokens of its code. The browser sends back a sheet of frames, and the
 * model looks at its own work before the reply.
 */
import { randomBytes } from "node:crypto";
import { Script } from "node:vm";
import type { ProducedFile, Tool, ToolContext, ToolResult } from "@/lib/agent/types";
import { mediaStoreEnabled, storeMedia } from "@/lib/server/media";
import { piDb } from "@/lib/server/pi";
import { STUDIO_MIME, type StudioJob } from "@/lib/studioFile";
import { askBrowser } from "./clientTool";
import { applyEdits } from "./miniApps";

const MAX_CODE = 40_000;
const ID = /^scn_[0-9a-f]{12}$/;
const keyOf = (uid: string, id: string) => `app:${uid}:${id}`;

export async function loadStudio(uid: string, id: string): Promise<StudioJob | null> {
  if (!ID.test(id)) return null;
  return (await piDb<{ value?: StudioJob } | null>("kv_get", { key: keyOf(uid, id) }))?.value ?? null;
}

/** Pictures of this chat the code names, as links the browser can open. */
async function picturesIn(text: string, ctx: ToolContext): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [id, url] of ctx.imageRefs) {
    if (!text.includes(id) || Object.keys(out).length >= 8) continue;
    if (url.startsWith("https://")) out[id] = url;
    else if (url.startsWith("data:") && mediaStoreEnabled()) {
      const sharp = (await import("sharp")).default;
      const bytes = await sharp(Buffer.from(url.split(",")[1] ?? "", "base64")).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
      const s = await storeMedia({ id: `img_${randomBytes(10).toString("hex")}`, kind: "image", mime: "image/webp", bytes, originalBytes: bytes.length, signal: ctx.signal });
      out[id] = s.url;
    }
  }
  return out;
}

function checkCode(code: string) {
  if (code.length > MAX_CODE) throw new Error(`The scene is too long (max ${MAX_CODE} characters).`);
  try {
    new Script(`(function(){${code}\n})`);
  } catch (e) {
    const line = /evalmachine\.<anonymous>:(\d+)/.exec((e as Error).stack ?? "")?.[1];
    throw new Error(`Not saved: JavaScript error${line ? ` (line ${line})` : ""}: ${(e as Error).message}. Fix it and call again.`);
  }
  if (!/\bfunction\s+draw\s*\(|\bdraw\s*=/.test(code)) throw new Error("Not saved: define function draw(k) { … }.");
}

const GOOD = "The frames are attached for you to check: is every word readable and spelled right, is the layout balanced, does each part match the request?";

export function studioTools(uid: string): Tool[] {
  /** Keep it, have the browser draw it, and let the model see the frames. */
  const show = async (job: StudioJob, args: Record<string, unknown>, tool: "edit_scene" | "edit_media", ctx: ToolContext): Promise<ToolResult> => {
    const id = `scn_${randomBytes(6).toString("hex")}`;
    // In the background nobody is there to draw it: it is shown when the chat is opened.
    const r = ctx.background ? null : await askBrowser(uid, { code: "", kind: "studio", job }, ctx, 60_000);
    if (r && !r.ok) throw new Error(`Not shown: ${r.stderr || "it could not be drawn"}. Fix it and call again.`);
    await piDb("kv_put", { key: keyOf(uid, id), value: job });
    const facts = r?.stdout ? (JSON.parse(r.stdout) as { width: number; height: number; duration: number; problems: string[] }) : null;
    const file: ProducedFile = {
      name: `${job.title.replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 60) || "Zamil"}.studio`,
      mime: STUDIO_MIME,
      base64: Buffer.from(JSON.stringify(job)).toString("base64"),
      size: JSON.stringify(job).length,
      spec: JSON.stringify({ tool, args: { id, ...args } }),
    };
    const what = facts ? (facts.duration ? `${facts.duration.toFixed(1)} s, ${facts.width}×${facts.height}` : `${facts.width}×${facts.height}`) : "";
    const sheet = r?.files?.[0]?.base64;
    return {
      text:
        `Shown to the user in a player with export buttons (id ${id}${what ? `, ${what}` : ""}).` +
        (facts?.problems.length ? ` PROBLEMS FOUND, fix them now with ${tool}: ${facts.problems.join("; ")}.` : "") +
        (sheet ? ` ${GOOD} Fix real problems with one more edit, then reply in one or two lines; don't paste code.` : " It is drawn when the user opens the chat, so there is nothing to check now: don't make it again. Reply in one or two lines; don't paste code."),
      files: [file],
      ...(sheet ? { viewImages: [`data:image/jpeg;base64,${sheet}`] } : {}),
    };
  };
  const load = async (id: unknown) => {
    const job = await loadStudio(uid, String(id));
    if (!job) throw new Error("That scene is no longer available (kept 30 days). Make it again.");
    return job;
  };
  const time = (description: string) => ({ type: "number", minimum: 0, description });
  return [
    {
      name: "create_scene",
      description:
        "Make a motion-graphics video (ad, intro, explainer, animated text, animated chart, 3D) or a still design (poster, logo, social post, thumbnail, card) by writing JavaScript that draws it. The user sees it at once and exports MP4, GIF or PNG. Real, sharp text in Arabic and English. No AI footage.",
      maxCallsPerTurn: 2,
      maxResultChars: 3_000,
      parameters: {
        type: "object",
        properties: { title: { type: "string" }, code: { type: "string", description: "const config = {…}; function draw(k) {…} — see the studio guide." } },
        required: ["title", "code"],
        additionalProperties: false,
      },
      preview: (a) => String(a.title ?? ""),
      async run(a, ctx) {
        const code = String(a.code);
        checkCode(code);
        return show({ title: String(a.title), code, images: await picturesIn(code, ctx) }, { edits: "[{find, replace}]" }, "edit_scene", ctx);
      },
    },
    {
      name: "edit_scene",
      description: "Change a scene with exact find/replace edits (each find must appear once). read_scene shows the current code.",
      maxCallsPerTurn: 4,
      maxResultChars: 3_000,
      parameters: {
        type: "object",
        properties: {
          id: { type: "string", description: "scn_…" },
          edits: { type: "array", minItems: 1, maxItems: 30, items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" } }, required: ["find", "replace"], additionalProperties: false } },
        },
        required: ["id", "edits"],
        additionalProperties: false,
      },
      async run(a, ctx) {
        const old = await load(a.id);
        if (!old.code) throw new Error("That is a media edit: change it with edit_media.");
        const code = applyEdits(old.code, a.edits as { find: string; replace: string }[], "read_scene");
        checkCode(code);
        return show({ ...old, code, images: { ...old.images, ...(await picturesIn(code, ctx)) } }, { edits: "[{find, replace}]" }, "edit_scene", ctx);
      },
    },
    {
      name: "read_scene",
      description: "The current code of a scene, before editing it.",
      maxResultChars: MAX_CODE,
      parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
      run: async (a) => ({ text: (await load(a.id)).code ?? "" }),
    },
    {
      name: "edit_media",
      description:
        "Edit video and sound files the user attached (they stay on their device): cut, join in order, speed, size for Reels/YouTube, rotate, captions, titles, logo, colours, fades, music, volume, compress, take the sound out. " +
        "To change an earlier edit, call again with the whole recipe. You can't hear the sound: for captions, ask for the words or use what the user wrote.",
      maxCallsPerTurn: 3,
      maxResultChars: 3_000,
      parameters: {
        type: "object",
        properties: {
          title: { type: "string" },
          parts: {
            type: "array", minItems: 1, maxItems: 40,
            description: "Pieces in the order they play. Leave out a piece to cut it.",
            items: { type: "object", properties: { file: { type: "string", description: "Exact name of the attached file" }, from: time("Seconds"), to: time("Seconds"), speed: { type: "number", minimum: 0.25, maximum: 8 }, volume: { type: "number", minimum: 0, maximum: 3, description: "0 = silent" } }, required: ["file"], additionalProperties: false },
          },
          output: { type: "string", enum: ["video", "gif", "audio"], description: "Default video (audio when the files are sound only)." },
          size: { type: "string", description: "9:16, 16:9, 1:1, 4:5 or e.g. 1280x720. Default: as the first file." },
          fit: { type: "string", enum: ["cover", "contain", "blur"], description: "When the shape changes: crop to fill, bars, or blurred sides." },
          max_edge: { type: "integer", minimum: 240, maximum: 1920, description: "Smaller file: 1280, 854…" },
          fps: { type: "integer", minimum: 5, maximum: 60 },
          rotate: { type: "integer", enum: [0, 90, 180, 270] },
          mirror: { type: "boolean" },
          brightness: { type: "number", minimum: -100, maximum: 100 },
          contrast: { type: "number", minimum: -100, maximum: 100 },
          saturation: { type: "number", minimum: -100, maximum: 100 },
          grayscale: { type: "boolean" },
          fade: { type: "number", minimum: 0, maximum: 5, description: "Fade in and out, seconds" },
          normalize: { type: "boolean", description: "Raise quiet sound" },
          music: { type: "string", enum: ["calm", "upbeat", "corporate", "epic", "lofi", "tech"] },
          music_volume: { type: "number", minimum: 0, maximum: 1 },
          texts: {
            type: "array", maxItems: 20,
            items: { type: "object", properties: { text: { type: "string" }, at: time("Seconds in the result"), to: time("Seconds"), position: { type: "string", enum: ["top", "center", "bottom"] }, size: { type: "number", minimum: 0.4, maximum: 2.5 }, color: { type: "string" }, background: { type: "string" }, animation: { type: "string", enum: ["none", "fade", "up", "words", "pop", "type", "wipe"] } }, required: ["text"], additionalProperties: false },
          },
          captions: { type: "array", maxItems: 200, items: { type: "object", properties: { at: time("Seconds in the result"), to: time("Seconds"), text: { type: "string" } }, required: ["at", "to", "text"], additionalProperties: false } },
          caption_style: { type: "string", enum: ["outline", "box"] },
          logo: { type: "object", properties: { image: { type: "string", description: "image id" }, corner: { type: "string", enum: ["top-left", "top-right", "bottom-left", "bottom-right"] }, width: { type: "number", minimum: 4, maximum: 60, description: "% of the width" }, opacity: { type: "number", minimum: 0.1, maximum: 1 } }, required: ["image"], additionalProperties: false },
        },
        required: ["title", "parts"],
        additionalProperties: false,
      },
      preview: (a) => String(a.title ?? ""),
      async run(a, ctx) {
        const { title, ...recipe } = a as { title: string } & NonNullable<StudioJob["recipe"]>;
        return show({ title, recipe, images: await picturesIn(JSON.stringify(recipe), ctx) }, a, "edit_media", ctx);
      },
    },
  ];
}
