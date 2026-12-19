/**
 * generate_image / edit_image — ChatGPT-style images in the chat, made by
 * muse-image-2.0. The chat model (muse-ember-1.1) writes the image prompt
 * and decides when to call these, so the expensive model only runs when
 * an image is actually wanted.
 */

import { randomUUID } from "node:crypto";
import { editImages, generateImages } from "@/lib/meta/client";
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

/** Bytes of an image the agent knows by id (upload_…, img_…). */
export async function loadImageBuffer(ctx: ToolContext, id: string, how: "ingredient" | "viewed" = "ingredient"): Promise<Buffer> {
  const ref = ctx.imageRefs.get(id);
  if (ref) ctx.noteImageUse?.(id, how);
  if (!ref) {
    const known = [...ctx.imageRefs.keys()].join(", ") || "none";
    throw new Error(`Unknown image id "${id}". Known ids: ${known}.`);
  }
  const dataUrl = await imageRefToDataUrl(ref, ctx.signal);
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

function resultText(images: ProducedImage[], verb: string): string {
  const ids = images.map((i) => i.id).join(", ");
  return (
    `${verb} ${images.length} image(s): ${ids}. They are already shown to the user in the chat — ` +
    "do not paste links or markdown images. Reply with one short line, and offer a tweak if useful. " +
    "To change one of them later, call edit_image with its id."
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
    "Create a new image from a text description (photos, illustrations, logos, posters, art, diagrams-as-pictures). " +
    "Call this whenever the user asks to draw, generate, design or imagine an image. " +
    "Write the prompt in ENGLISH, detailed and visual: subject, style, composition, lighting, colors, mood, and any exact text to render in quotes. " +
    "Keep the user's intent; do not add things they did not ask for. Do NOT ask for text in the picture — add text afterwards with image_add_text. " +
    'Example: {"prompt": "A steaming cup of Arabic coffee on a carved wooden table, warm morning light, editorial photo, shallow depth of field", "aspect_ratio": "portrait"}.',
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

export const editImageTool: Tool = {
  name: "edit_image",
  description:
    "Edit or transform existing images: change colors, style, background, add or remove objects, combine images, " +
    "or make a variation. Use the image ids you were given (upload_… for images the user attached, img_… for images you made). " +
    "If the user says 'it' or 'the image', use the most recent relevant image. Write the instruction in ENGLISH, describing the desired result.",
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
      prompt: { type: "string", description: "English instruction describing the edited result." },
      aspect_ratio: ASPECT_SCHEMA,
    },
    required: ["image_ids", "prompt"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.prompt === "string" ? args.prompt : undefined),
  async run(args, ctx) {
    const prompt = promptOf(args);
    const ids = Array.isArray(args.image_ids) ? args.image_ids.filter((x): x is string => typeof x === "string") : [];
    if (ids.length === 0) throw new Error("image_ids is required.");
    const refs = ids.slice(0, 4).map((id) => {
      const url = ctx.imageRefs.get(id);
      if (!url) {
        const known = [...ctx.imageRefs.keys()].join(", ") || "none";
        throw new Error(`Unknown image id "${id}". Known ids: ${known}.`);
      }
      return url;
    });
    for (const id of ids.slice(0, 4)) ctx.noteImageUse?.(id, "ingredient");
    const sources = await Promise.all(refs.map((r) => imageRefToDataUrl(r, ctx.signal)));
    // Without an explicit aspect ratio the model keeps the source's shape.
    const aspect = typeof args.aspect_ratio === "string" && args.aspect_ratio in ASPECTS ? aspectOf(args.aspect_ratio) : null;
    const target = aspect ? ASPECTS[aspect] : null;
    await checkQuota(ctx);
    const id = newImageId();
    ctx.emit({ type: "image_pending", id, width: target?.width ?? 1024, height: target?.height ?? 1024 });
    const data = await editImages(
      { apiKey: ctx.apiKey, baseURL: ctx.baseURL },
      {
        model: IMAGE_MODEL,
        prompt,
        images: sources,
        ...(target ? { size: `${target.width}x${target.height}` } : {}),
        signal: ctx.signal,
      },
    );
    const d = data[0];
    const dims = parseSize(d.size) ?? target ?? { width: 1024, height: 1024 };
    const images: ProducedImage[] = [await finalizeImage(ctx, id, d.b64, prompt, dims)];
    return { text: resultText(images, "Edited into"), images };
  },
};
