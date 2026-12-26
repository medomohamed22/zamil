/**
 * generate_image / edit_image — ChatGPT-style images in the chat, made by
 * muse-image-2.0. The chat model (muse-ember-1.1) writes the image prompt
 * and decides when to call these, so the expensive model only runs when
 * an image is actually wanted.
 */

import { randomUUID } from "node:crypto";
import { editImages, generateImages } from "@/lib/meta/client";
import { renderDesign, type DesignSpec } from "@/lib/image/editor";
import { IMAGE_MODEL } from "@/lib/meta/models";
import { compressImage, imageRefToDataUrl, mediaStoreEnabled, storeMedia } from "@/lib/server/media";
import { rateLimit } from "@/lib/server/rateLimit";
import type { ProducedImage, Tool, ToolContext } from "@/lib/agent/types";

/** Sizes are multiples of 16 within the model's pixel range (~1 MP keeps cost and payload down). */
export const ASPECTS = {
  square: { width: 1024, height: 1024 },
  portrait: { width: 832, height: 1216 },
  landscape: { width: 1216, height: 832 },
  wide: { width: 1344, height: 768 },
  tall: { width: 768, height: 1344 },
} as const;
export type Aspect = keyof typeof ASPECTS;

/** Images per day per client on the shared server key (own keys are not limited). */
const SERVER_KEY_IMAGES_PER_DAY = 10;

function aspectOf(v: unknown): Aspect {
  return typeof v === "string" && v in ASPECTS ? (v as Aspect) : "square";
}

export function parseSize(size: string | undefined): { width: number; height: number } | null {
  const m = typeof size === "string" ? /^(\d+)x(\d+)$/.exec(size) : null;
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

export function newImageId(): string {
  return `img_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

async function checkQuota(ctx: ToolContext, count = 1) {
  if (!ctx.serverKey) return;
  if (ctx.consumeQuota) return ctx.consumeQuota("image", count);
  const r = rateLimit(`img:${ctx.clientId}`, SERVER_KEY_IMAGES_PER_DAY, 24 * 60 * 60 * 1000, Date.now(), count);
  if (!r.ok) {
    throw new Error(
      "Daily image limit reached on the shared key. Tell the user to add their own Meta API key in Settings to make more images.",
    );
  }
}

function promptOf(args: Record<string, unknown>): string {
  const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
  if (!prompt) throw new Error("A prompt is required.");
  if (prompt.length > 4000) throw new Error("The prompt is too long (max 4000 characters).");
  return prompt;
}

/**
 * Compress a generated image and, when Supabase is configured, store it for
 * 30 days and return its signed URL; otherwise return a (smaller) data URL.
 */
export async function finalizeImage(
  ctx: ToolContext,
  id: string,
  b64: string,
  prompt: string,
  dims: { width: number; height: number },
): Promise<ProducedImage> {
  return finalizeImageBuffer(ctx, id, Buffer.from(b64, "base64"), prompt, dims);
}

/**
 * Compress an image and, when Supabase is configured, store it for 30 days
 * and return its signed URL; otherwise return a (smaller) data URL.
 */
export async function finalizeImageBuffer(
  ctx: ToolContext,
  id: string,
  original: Buffer,
  prompt: string,
  dims: { width: number; height: number },
  design?: unknown,
): Promise<ProducedImage> {
  const c = await compressImage(original);
  const width = c.width ?? dims.width;
  const height = c.height ?? dims.height;
  const extra = design ? { design } : {};
  if (mediaStoreEnabled()) {
    try {
      const stored = await storeMedia({ id, kind: "image", mime: c.mime, bytes: c.bytes, originalBytes: original.length, signal: ctx.signal });
      return { id, url: stored.url, mime: c.mime, width, height, prompt, ...extra };
    } catch {
      // Storage down: fall back to inline so the user still gets the image.
    }
  }
  return { id, url: `data:${c.mime};base64,${c.bytes.toString("base64")}`, mime: c.mime, width, height, prompt, ...extra };
}

/** Where a picture is: one of this chat, or any picture made for this user in the last 30 days. */
export async function imageRef(ctx: ToolContext, id: string): Promise<string> {
  const here = ctx.imageRefs.get(id) ?? (await ctx.made.image(id))?.url;
  if (!here) {
    const known = [...ctx.imageRefs.keys()].join(", ") || "none";
    throw new Error(`Unknown image id "${id}". Known ids: ${known}.`);
  }
  ctx.imageRefs.set(id, here);
  return here;
}

/** Bytes of an image the agent knows by id (upload_…, img_…). */
export async function loadImageBuffer(ctx: ToolContext, id: string, how: "ingredient" | "viewed" = "ingredient"): Promise<Buffer> {
  const ref = await imageRef(ctx, id);
  ctx.noteImageUse?.(id, how);
  const dataUrl = await imageRefToDataUrl(ref, ctx.signal);
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

function resultText(images: ProducedImage[], verb: string): string {
  const ids = images.map((i) => i.id).join(", ");
  return (
    `${verb} ${images.length} image(s): ${ids}. They are already shown to the user in the chat — ` +
    "do not paste links or markdown images. Reply with one short line, and offer a tweak if useful. " +
    "To change one of them later, edit it by its id; don't make it again."
  );
}

const ASPECT_SCHEMA = {
  type: "string",
  enum: Object.keys(ASPECTS),
  description: "square (default), portrait, landscape, wide (16:9) or tall (9:16).",
};

export const generateImageTool: Tool = {
  name: "generate_image",
  description:
    "Create a new image (photo, illustration, logo, poster, art). Prompt in ENGLISH, detailed and visual: subject, style, composition, lighting, colours, mood. Keep the user's intent; add nothing they didn't ask for. Only for a NEW picture: to change one that exists, use the image_editing group. " +
    "The picture has no words, and a request for a picture (also for an ad, a post or a story) is finished with it: write nothing on it unless the user asked for words. Only a menu, card, invitation, poster or a design with given words needs them: then write them with design_compose before you reply.",
  parameters: {
    type: "object",
    properties: {
      prompt: { type: "string", description: "Detailed English image prompt." },
      aspect_ratio: ASPECT_SCHEMA,
      count: { type: "integer", minimum: 1, maximum: 2, description: "Number of variants (default 1)." },
    },
    required: ["prompt"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.prompt === "string" ? args.prompt : undefined),
  async run(args, ctx) {
    const prompt = promptOf(args);
    const { width, height } = ASPECTS[aspectOf(args.aspect_ratio)];
    const count = args.count === 2 ? 2 : 1;
    await checkQuota(ctx, count);
    const ids = Array.from({ length: count }, newImageId);
    for (const id of ids) ctx.emit({ type: "image_pending", id, width, height });
    const data = await generateImages(
      { apiKey: ctx.apiKey, baseURL: ctx.baseURL },
      { model: IMAGE_MODEL, prompt, size: `${width}x${height}`, n: count, signal: ctx.signal },
    );
    const images: ProducedImage[] = await Promise.all(
      data.slice(0, count).map((d, i) => finalizeImage(ctx, ids[i] ?? newImageId(), d.b64, prompt, { width, height })),
    );
    return { text: resultText(images, "Generated"), images };
  },
};

/** Added when the user drew on a copy of the picture to show where. */
const GUIDE_NOTE = " The LAST image is only a guide: it is the same picture with red marks drawn by the user to show WHERE to change. Change only the marked area of the first image and never draw any red mark.";

export const editImageTool: Tool = {
  name: "edit_image",
  description:
    "Change WHAT A PICTURE SHOWS with the image model: add, remove or replace objects, background, light, style, or make a variation. Everything else stays the same. Costs one of the user's daily images. " +
    "Never for words written on it, their colour, size or place: that is edit_design (exact and free); only words that are part of an attached photo itself are erased here. On a picture with words or shapes on it, only the picture under them is changed and they are put back by themselves, so don't mention them in the prompt. " +
    "Ids: upload_… for images the user attached, img_… for images you made. If the user marked an area in red: image_ids = [the original img_ id named in the message], marked_id = the attached upload_ id.",
  parameters: {
    type: "object",
    properties: {
      image_ids: {
        type: "array",
        items: { type: "string" },
        minItems: 1,
        maxItems: 4,
        description: "Ids of the source images (first one is the main image).",
      },
      prompt: { type: "string", description: "English instruction: the change, and that everything else stays exactly the same." },
      marked_id: { type: "string", description: "The copy the user drew red marks on, if any." },
      aspect_ratio: ASPECT_SCHEMA,
    },
    required: ["image_ids", "prompt"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.prompt === "string" ? args.prompt : undefined),
  async run(args, ctx) {
    const prompt = promptOf(args);
    const ids = (Array.isArray(args.image_ids) ? args.image_ids.filter((x): x is string => typeof x === "string") : []).slice(0, 4);
    if (ids.length === 0) throw new Error("image_ids is required.");
    // Words and shapes sit on layers: change the picture under them and put them back untouched.
    const design = (await ctx.made.image(ids[0]))?.design as DesignSpec | undefined;
    const under = design?.background?.image_id;
    const marked = typeof args.marked_id === "string" && args.marked_id && !ids.includes(args.marked_id) ? args.marked_id : null;
    const from = [under ?? ids[0], ...ids.slice(1), ...(marked ? [marked] : [])].slice(0, 5);
    const refs = await Promise.all(from.map((id) => imageRef(ctx, id)));
    for (const id of [...ids, ...from]) ctx.noteImageUse?.(id, "ingredient");
    const sources = await Promise.all(refs.map((r) => imageRefToDataUrl(r, ctx.signal)));
    // Without an explicit aspect ratio the model keeps the source's shape.
    const aspect = typeof args.aspect_ratio === "string" && args.aspect_ratio in ASPECTS ? aspectOf(args.aspect_ratio) : null;
    const target = aspect ? ASPECTS[aspect] : null;
    await checkQuota(ctx);
    const id = newImageId();
    ctx.emit({ type: "image_pending", id, width: target?.width ?? design?.width ?? 1024, height: target?.height ?? design?.height ?? 1024 });
    const data = await editImages(
      { apiKey: ctx.apiKey, baseURL: ctx.baseURL },
      {
        model: IMAGE_MODEL,
        prompt: marked ? prompt + GUIDE_NOTE : prompt,
        images: sources,
        ...(target ? { size: `${target.width}x${target.height}` } : {}),
        signal: ctx.signal,
      },
    );
    const d = data[0];
    const dims = parseSize(d.size) ?? target ?? { width: 1024, height: 1024 };
    if (!design || !under) {
      const image = await finalizeImage(ctx, id, d.b64, prompt, dims);
      return { text: resultText([image], "Edited into"), images: [image] };
    }
    const base = await finalizeImage(ctx, newImageId(), d.b64, prompt, dims);
    ctx.imageRefs.set(base.id, base.url);
    ctx.made.keepImage(base.id, { url: base.url });
    const spec: DesignSpec = { ...design, ...(target ?? {}), background: { ...design.background, image_id: base.id } };
    const image = await finalizeImageBuffer(ctx, id, await renderDesign(spec, (x) => loadImageBuffer(ctx, x)), prompt, { width: spec.width, height: spec.height }, spec);
    return { text: `${resultText([image], "Edited into")} The words and shapes on it were kept exactly as they were.`, images: [{ ...image, clean: base.url }] };
  },
};
