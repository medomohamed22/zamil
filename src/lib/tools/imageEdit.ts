/**
 * Photoshop-like image tools: exact, free edits on images the agent already
 * has (uploads and generated images), plus view_image so the model can look
 * at a result and check it. Text is rendered with real Arabic fonts, so the
 * best way to put words on a picture is: generate it WITHOUT text, then
 * image_add_text. Words and shapes are kept as layers (see ./layers).
 */

import { ANCHORS, calmestBand, collage, cropResize, PRESETS, sizeOf, type Anchor, type DesignLayer, type DesignSpec } from "@/lib/image/editor";
import type { ProducedImage, Tool, ToolContext } from "@/lib/agent/types";
import { finalizeImageBuffer, loadImageBuffer, newImageId } from "./images";
import { addLayer, describeLayers, draw, lasting, layersOf } from "./layers";

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function output(ctx: ToolContext, bytes: Buffer, label: string): Promise<{ text: string; images: ProducedImage[] }> {
  const id = newImageId();
  const dims = await sizeOf(bytes);
  ctx.emit({ type: "image_pending", id, width: dims.width, height: dims.height });
  const img = await finalizeImageBuffer(ctx, id, bytes, label, dims);
  return {
    text:
      `Done: new image ${id} (${dims.width}×${dims.height}). It is shown to the user. ` +
      "If the result matters (text placement, readability), call view_image to check it before replying.",
    images: [img],
  };
}

const ANCHOR_SCHEMA = { type: "string", enum: [...ANCHORS, "auto"], description: "Where to place it. 'auto' picks the calmest area." };
const IMAGE_ID = { type: "string", description: "Id of the source image (upload_… or img_…)." };

export const imageAddTextTool: Tool = {
  name: "image_add_text",
  description:
    "Write text on an image with real fonts (perfect Arabic shaping and right-to-left): titles, captions, prices, quotes, watermarks. " +
    "Prefer this over asking the image model to draw text. Options: font (cairo, tajawal, amiri), weight, size_pct, color ('auto' picks a readable color), " +
    "stroke/shadow, a background box, position. Letters, digits and punctuation only — emoji and symbols are removed. " +
    'Example: {"image_id": "img_ab12cd34ef56", "text": "خصم 20%\\nلفترة محدودة", "anchor": "bottom", "size_pct": 9, "weight": "black", "color": "#ffffff", "background": {"color": "#c0392b", "opacity": 0.9}}.',
  parameters: {
    type: "object",
    properties: {
      image_id: IMAGE_ID,
      text: { type: "string", description: "Exact text; use \\n for line breaks." },
      anchor: ANCHOR_SCHEMA,
      font: { type: "string", enum: ["cairo", "tajawal", "amiri"], description: "cairo = modern bold (default), tajawal = clean, amiri = classic/calligraphic." },
      weight: { type: "string", enum: ["regular", "bold", "black"] },
      size_pct: { type: "number", description: "Font size as % of the image's shorter side (default 7; titles 9-14, captions 4-6)." },
      color: { type: "string", description: "Hex like #ffffff or 'auto'." },
      stroke_color: { type: "string" },
      stroke_width: { type: "number", description: "Outline thickness in px (0-20)." },
      shadow: { type: "boolean" },
      background: {
        type: "object",
        properties: { color: { type: "string" }, opacity: { type: "number" }, padding_pct: { type: "number" }, radius: { type: "number" } },
        additionalProperties: false,
        description: "Optional box behind the text for readability.",
      },
      max_width_pct: { type: "number", description: "Max text width as % of the image width (default 85)." },
      align: { type: "string", enum: ["left", "center", "right"] },
      margin_pct: { type: "number" },
    },
    required: ["image_id", "text"],
    additionalProperties: false,
  },
  preview: (a) => str(a.text),
  async run(a, ctx) {
    const id = String(a.image_id);
    const bg = a.background as { color?: string; opacity?: number; padding_pct?: number; radius?: number } | undefined;
    const text = String(a.text ?? "").replace(/\\n/g, "\n");
    if (!text.trim()) throw new Error("text is empty.");
    const anchor = str(a.anchor) && a.anchor !== "auto" ? (a.anchor as Anchor) : await calmestBand(await loadImageBuffer(ctx, id));
    const layer: DesignLayer = {
      type: "text", text, anchor,
      font: str(a.font), weight: str(a.weight), size_pct: num(a.size_pct), color: str(a.color), stroke_color: str(a.stroke_color), stroke_width: num(a.stroke_width),
      ...(a.shadow === true ? { shadow: true } : {}),
      ...(bg ? { background: bg } : {}),
      max_width_pct: num(a.max_width_pct), align: a.align === "left" || a.align === "right" ? a.align : "center", margin_pct: num(a.margin_pct),
    };
    return addLayer(ctx, id, JSON.parse(JSON.stringify(layer)) as DesignLayer, `text: ${text.slice(0, 80)}`);
  },
};

export const imageOverlayTool: Tool = {
  name: "image_overlay",
  description: "Place one image on top of another (a logo, product photo, watermark or sticker), with position, size, opacity and rounded corners.",
  parameters: {
    type: "object",
    properties: {
      image_id: IMAGE_ID,
      overlay_id: { type: "string", description: "Id of the image to place on top." },
      anchor: { type: "string", enum: ANCHORS },
      scale_pct: { type: "number", description: "Overlay width as % of the base width (default 20)." },
      opacity: { type: "number", description: "0-1 (default 1)." },
      margin_pct: { type: "number" },
      radius_pct: { type: "number", description: "Rounded corners, % of the overlay's shorter side." },
    },
    required: ["image_id", "overlay_id"],
    additionalProperties: false,
  },
  async run(a, ctx) {
    const logo = await lasting(ctx, String(a.overlay_id));
    ctx.noteImageUse?.(String(a.overlay_id), "ingredient");
    return addLayer(ctx, String(a.image_id), clean({ type: "logo", image_id: logo, anchor: (str(a.anchor) as Anchor) ?? "bottom-right", scale_pct: num(a.scale_pct), opacity: num(a.opacity), margin_pct: num(a.margin_pct), radius_pct: num(a.radius_pct) }), "overlay");
  },
};

export const imageAdjustTool: Tool = {
  name: "image_adjust",
  description: "Adjust an image: brightness, contrast, saturation (multipliers, 1 = unchanged), hue shift, blur, sharpen, black & white, sepia.",
  parameters: {
    type: "object",
    properties: {
      image_id: IMAGE_ID,
      brightness: { type: "number" },
      contrast: { type: "number" },
      saturation: { type: "number" },
      hue: { type: "number", description: "Degrees." },
      blur: { type: "number", description: "Blur radius (e.g. 3 soft, 15 strong)." },
      sharpen: { type: "boolean" },
      grayscale: { type: "boolean" },
      sepia: { type: "boolean" },
    },
    required: ["image_id"],
    additionalProperties: false,
  },
  async run(a, ctx) {
    const layer = { type: "adjust" as const, brightness: num(a.brightness), contrast: num(a.contrast), saturation: num(a.saturation), hue: num(a.hue), blur: num(a.blur), ...(a.sharpen === true ? { sharpen: true } : {}), ...(a.grayscale === true ? { grayscale: true } : {}), ...(a.sepia === true ? { sepia: true } : {}) };
    return addLayer(ctx, String(a.image_id), clean(layer), "adjusted");
  },
};

export const imageCropResizeTool: Tool = {
  name: "image_crop_resize",
  description:
    `Crop or resize an image to an exact size or a social preset (${Object.keys(PRESETS).join(", ")}). ` +
    "fit 'cover' fills and crops (focus 'attention' keeps the subject), 'contain' fits with padding.",
  parameters: {
    type: "object",
    properties: {
      image_id: IMAGE_ID,
      preset: { type: "string", enum: Object.keys(PRESETS) },
      width: { type: "number" },
      height: { type: "number" },
      fit: { type: "string", enum: ["cover", "contain", "fill"] },
      focus: { type: "string", enum: ["center", "attention", "entropy"] },
      background: { type: "string", description: "Padding color for 'contain'." },
    },
    required: ["image_id"],
    additionalProperties: false,
  },
  async run(a, ctx) {
    const id = String(a.image_id);
    const label = `resized ${str(a.preset) ?? ""}`;
    const spec = (await ctx.made.image(id))?.design ? await layersOf(ctx, id) : null;
    if (spec?.layers.length) {
      // Words and shapes are laid out again for the new shape, never cut.
      const preset = str(a.preset) ? PRESETS[str(a.preset) as keyof typeof PRESETS] : undefined;
      const width = preset?.width ?? num(a.width) ?? (num(a.height) ? Math.round((spec.width * num(a.height)!) / spec.height) : spec.width);
      const height = preset?.height ?? num(a.height) ?? Math.round((spec.height * width) / spec.width);
      const next = { ...spec, width, height, background: clean({ ...spec.background, fit: str(a.fit) as never, focus: str(a.focus) as never, color: str(a.background) ?? spec.background?.color }) };
      return draw(ctx, next, label, id);
    }
    const base = await loadImageBuffer(ctx, id);
    const out = await cropResize(base, {
      preset: str(a.preset),
      width: num(a.width),
      height: num(a.height),
      fit: (str(a.fit) as never) ?? "cover",
      focus: (str(a.focus) as never) ?? "attention",
      background: str(a.background),
    });
    return output(ctx, out, label);
  },
};

export const imageShapeTool: Tool = {
  name: "image_shape",
  description:
    "Draw on an image: 'rect' (a solid band/box, e.g. behind text), 'gradient' (fade band, great under titles), 'border', 'rounded_corners', 'vignette'.",
  parameters: {
    type: "object",
    properties: {
      image_id: IMAGE_ID,
      shape: { type: "string", enum: ["rect", "gradient", "border", "rounded_corners", "vignette"] },
      color: { type: "string" },
      to_color: { type: "string", description: "Gradient end color." },
      opacity: { type: "number" },
      anchor: { type: "string", enum: ANCHORS },
      width_pct: { type: "number" },
      height_pct: { type: "number" },
      radius_pct: { type: "number" },
      thickness_pct: { type: "number" },
    },
    required: ["image_id", "shape"],
    additionalProperties: false,
  },
  async run(a, ctx) {
    const shape = String(a.shape);
    const layer: DesignLayer =
      shape === "rect" || shape === "gradient"
        ? { type: "rect", anchor: (str(a.anchor) as Anchor) ?? "bottom", width_pct: num(a.width_pct), height_pct: num(a.height_pct), color: str(a.color) ?? (shape === "gradient" ? "#00000000" : undefined), to_color: str(a.to_color) ?? (shape === "gradient" ? "#000000" : undefined), opacity: num(a.opacity), radius_pct: num(a.radius_pct) }
        : { type: "effect", effect: shape as "border", color: str(a.color), opacity: num(a.opacity), radius_pct: num(a.radius_pct), thickness_pct: num(a.thickness_pct) };
    return addLayer(ctx, String(a.image_id), clean(layer), shape);
  },
};

export const imageCollageTool: Tool = {
  name: "image_collage",
  description: "Combine 2-12 images into one grid (before/after, product variants, mood boards).",
  parameters: {
    type: "object",
    properties: {
      image_ids: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 12 },
      columns: { type: "integer" },
      gap_pct: { type: "number" },
      background: { type: "string" },
      radius_pct: { type: "number" },
    },
    required: ["image_ids"],
    additionalProperties: false,
  },
  async run(a, ctx) {
    const ids = Array.isArray(a.image_ids) ? (a.image_ids as unknown[]).map(String).slice(0, 12) : [];
    const imgs = await Promise.all(ids.map((id) => loadImageBuffer(ctx, id)));
    const out = await collage(imgs, { columns: num(a.columns), gapPct: num(a.gap_pct), background: str(a.background), radiusPct: num(a.radius_pct) });
    return output(ctx, out, "collage");
  },
};

/** One layer of a design (design_compose and edit_design). */
const LAYER_PROPS = {
  type: { type: "string", enum: ["image", "text", "rect", "logo", "effect", "adjust"] },
  image_id: { type: "string" },
  text: { type: "string" },
  x_pct: { type: "number" }, y_pct: { type: "number" }, width_pct: { type: "number" }, height_pct: { type: "number" },
  fit: { type: "string", enum: ["cover", "contain"] },
  radius_pct: { type: "number" }, opacity: { type: "number" }, scale_pct: { type: "number", description: "logo" },
  anchor: { type: "string", enum: ANCHORS },
  font: { type: "string", enum: ["cairo", "tajawal", "amiri"] },
  weight: { type: "string", enum: ["regular", "bold", "black"] },
  size_pct: { type: "number" }, color: { type: "string" }, to_color: { type: "string" }, stroke_color: { type: "string" }, stroke_width: { type: "number" },
  shadow: { type: "boolean" },
  background: { type: "object", properties: { color: { type: "string" }, opacity: { type: "number" }, padding_pct: { type: "number" }, radius: { type: "number" } }, additionalProperties: false },
  max_width_pct: { type: "number" }, align: { type: "string", enum: ["left", "center", "right"] }, margin_pct: { type: "number" },
  effect: { type: "string", enum: ["border", "rounded_corners", "vignette"] }, thickness_pct: { type: "number" },
  brightness: { type: "number" }, contrast: { type: "number" }, saturation: { type: "number" }, hue: { type: "number" }, blur: { type: "number" }, grayscale: { type: "boolean" }, sepia: { type: "boolean" }, sharpen: { type: "boolean" },
} as const;

function checkLayers(layers: DesignLayer[]) {
  for (const l of layers) {
    if (l.type === "text" && !str(l.text)) throw new Error("Every text layer needs text.");
    if ((l.type === "image" || l.type === "logo") && !str(l.image_id)) throw new Error("Every image or logo layer needs image_id.");
    if (l.type === "effect" && !l.effect) throw new Error("An effect layer needs effect.");
  }
}

/** Without the fields that were not given. */
const clean = <T extends object>(o: T): T => JSON.parse(JSON.stringify(o)) as T;

export const designComposeTool: Tool = {
  name: "design_compose",
  description:
    "Build a layered design like a Canva page: posters, social posts, ads, invitations, thumbnails, menus. " +
    "Set width/height (px), a background (color, gradient to_color, or image_id), then layers in order: " +
    "image layers (image_id, x_pct, y_pct, width_pct, height_pct, fit, radius_pct, opacity), " +
    "rect layers (anchor, width_pct, height_pct, color, to_color for gradient, opacity, radius_pct), " +
    "text layers (text, anchor, font cairo|tajawal|amiri, weight, size_pct, color, stroke_color, shadow, background {color, opacity}, max_width_pct, align). " +
    "Only for a new design: one that exists is changed with edit_design. " +
    'Example: {"width": 1080, "height": 1080, "background": {"image_id": "img_ab12cd34ef56"}, "layers": [{"type": "rect", "anchor": "bottom", "width_pct": 100, "height_pct": 35, "color": "#000000", "opacity": 0.55}, {"type": "text", "text": "خصم 20%", "anchor": "bottom", "margin_pct": 16, "font": "cairo", "weight": "black", "size_pct": 11, "color": "#ffffff"}]}.',
  parameters: {
    type: "object",
    properties: {
      width: { type: "integer" },
      height: { type: "integer" },
      background: {
        type: "object",
        properties: { color: { type: "string" }, to_color: { type: "string" }, image_id: { type: "string" } },
        additionalProperties: false,
      },
      layers: {
        type: "array",
        maxItems: 30,
        items: { type: "object", properties: LAYER_PROPS, required: ["type"], additionalProperties: false },
      },
    },
    required: ["width", "height", "layers"],
    additionalProperties: false,
  },
  preview: (a) => `${a.width}×${a.height}, ${Array.isArray(a.layers) ? a.layers.length : 0} layers`,
  async run(a, ctx) {
    const spec = a as unknown as DesignSpec;
    checkLayers(spec.layers ?? []);
    const keep = structuredClone(spec);
    if (keep.background?.image_id) {
      ctx.noteImageUse?.(keep.background.image_id, "ingredient");
      keep.background.image_id = await lasting(ctx, keep.background.image_id);
    }
    for (const l of keep.layers) {
      if (l.type !== "image" && l.type !== "logo") continue;
      ctx.noteImageUse?.(l.image_id, "ingredient");
      l.image_id = await lasting(ctx, l.image_id);
    }
    return draw(ctx, keep, "design");
  },
};

export const editDesignTool: Tool = {
  name: "edit_design",
  description:
    "Change the words, shapes or logo on a picture made here, exactly and for free; the picture under them stays untouched. Use it for every request about what is WRITTEN: other words, spelling, colour, font, size, place, adding or removing words, or a design in another size. " +
    "replace_text changes words; change edits one layer by its number (1 = first in the design spec), giving only what changes; remove takes layers out (remove_words: all of them, back to the clean picture); add puts new layers on top. All changes in one call. " +
    'Example: {"image_id": "img_ab12cd34ef56", "replace_text": [{"find": "يجهز لك بكرة Zamil", "replace": "Zamil يجهز لك بكرة"}], "change": [{"layer": 2, "color": "#ffd54f"}]}.',
  parameters: {
    type: "object",
    properties: {
      image_id: IMAGE_ID,
      replace_text: { type: "array", maxItems: 20, items: { type: "object", properties: { find: { type: "string", description: "Words now on the picture (a part is enough)." }, replace: { type: "string" } }, required: ["find", "replace"], additionalProperties: false } },
      change: { type: "array", maxItems: 20, items: { type: "object", properties: { layer: { type: "integer", minimum: 1 }, ...LAYER_PROPS }, required: ["layer"], additionalProperties: false } },
      remove: { type: "array", maxItems: 30, items: { type: "integer", minimum: 1 } },
      remove_words: { type: "boolean" },
      add: { type: "array", maxItems: 10, items: { type: "object", properties: LAYER_PROPS, required: ["type"], additionalProperties: false } },
      background: { type: "object", properties: { color: { type: "string" }, to_color: { type: "string" }, image_id: { type: "string" } }, additionalProperties: false, description: "Another picture or colour under the same words." },
      width: { type: "integer" },
      height: { type: "integer" },
    },
    required: ["image_id"],
    additionalProperties: false,
  },
  preview: (a) => (a.replace_text as { replace?: string }[] | undefined)?.[0]?.replace ?? (a.remove_words ? "remove words" : undefined),
  async run(a, ctx) {
    const id = String(a.image_id);
    const spec = await layersOf(ctx, id);
    const before = JSON.stringify(spec);
    const say = () => describeLayers(spec);
    const same = (t: string) => t.replace(/\\n/g, "\n").replace(/[\u064B-\u0652\u0640]/g, "").replace(/\s+/g, " ").trim();
    for (const r of (a.replace_text ?? []) as { find: string; replace: string }[]) {
      const words = r.replace.replace(/\\n/g, "\n");
      const exact = spec.layers.filter((l) => l.type === "text" && l.text.includes(r.find));
      // Copied without its diacritics or line breaks: the whole layer is meant when all of it matches.
      const loose = exact.length ? [] : spec.layers.filter((l) => l.type === "text" && same(l.text) === same(r.find));
      const hit = exact.length ? exact : loose;
      if (!hit.length) throw new Error(`"${r.find}" isn't written in a layer. ${say()}${spec.layers.some((l) => l.type === "text") ? "" : " If words are visible, they are part of the picture itself: erase them with edit_image, then write the new ones with image_add_text."}`);
      for (const l of hit) if (l.type === "text") l.text = exact.length ? l.text.split(r.find).join(words) : words;
    }
    const at = (n: number) => {
      if (!spec.layers[n - 1]) throw new Error(`There is no layer ${n}. ${say()}`);
      return spec.layers[n - 1];
    };
    for (const c of (a.change ?? []) as ({ layer: number } & Record<string, unknown>)[]) {
      const { layer, type, ...rest } = c;
      const l = at(layer);
      if (type !== undefined && type !== l.type) throw new Error(`Layer ${layer} is ${l.type}, not ${String(type)}. ${say()}`);
      if (typeof rest.text === "string") rest.text = rest.text.replace(/\\n/g, "\n");
      Object.assign(l, rest);
    }
    const gone = new Set((a.remove ?? []) as number[]);
    gone.forEach(at);
    const onlyWords = a.remove_words === true;
    spec.layers = spec.layers.filter((l, i) => !gone.has(i + 1) && !(onlyWords && l.type === "text"));
    // A band drawn only to carry words means nothing without them.
    if (onlyWords && !spec.layers.some((l) => l.type === "image" || l.type === "logo")) spec.layers = spec.layers.filter((l) => l.type !== "rect");
    for (const l of (a.add ?? []) as DesignLayer[]) spec.layers.push(l.type === "text" ? { ...l, text: String(l.text ?? "").replace(/\\n/g, "\n") } : l);
    if (a.background) spec.background = { ...spec.background, ...(a.background as object) };
    if (num(a.width)) spec.width = num(a.width)!;
    if (num(a.height)) spec.height = num(a.height)!;
    checkLayers(spec.layers);
    if (JSON.stringify(spec) === before) throw new Error(`No change was given. ${say()}`);
    if (spec.background?.image_id) spec.background.image_id = await lasting(ctx, spec.background.image_id);
    for (const l of spec.layers) if (l.type === "image" || l.type === "logo") l.image_id = await lasting(ctx, l.image_id);
    return draw(ctx, spec, "design", id);
  },
};

export const viewImageTool: Tool = {
  name: "view_image",
  description:
    "Look at an image (uploaded or made in this chat) to check it: is the text readable and correctly spelled, is anything missing, does it match the request? " +
    "Use it once after important edits; then fix problems with another edit.",
  parameters: {
    type: "object",
    properties: { image_id: IMAGE_ID },
    required: ["image_id"],
    additionalProperties: false,
  },
  async run(a, ctx) {
    const id = String(a.image_id);
    const buf = await loadImageBuffer(ctx, id, "viewed");
    // Small preview keeps vision tokens low.
    const sharp = (await import("sharp")).default;
    const preview = await sharp(buf).rotate().resize(768, 768, { fit: "inside" }).jpeg({ quality: 80 }).toBuffer();
    return { text: `Image ${id} is attached below for you to inspect.`, viewImages: [`data:image/jpeg;base64,${preview.toString("base64")}`] };
  },
};

export const imageEditTools: Tool[] = [
  imageAddTextTool,
  imageShapeTool,
  imageOverlayTool,
  imageAdjustTool,
  imageCropResizeTool,
  imageCollageTool,
  designComposeTool,
  editDesignTool,
  viewImageTool,
];
