/**
 * Photoshop-like image tools: exact, free edits on images the agent already
 * has (uploads and generated images), plus view_image so the model can look
 * at a result and check it. Text is rendered with real Arabic fonts, so the
 * best way to put words on a picture is: generate it WITHOUT text, then
 * image_add_text.
 */

import { addShape, addText, adjust, ANCHORS, collage, cropResize, overlay, PRESETS, renderDesign, sizeOf, type DesignSpec } from "@/lib/image/editor";
import type { ProducedImage, Tool, ToolContext } from "@/lib/agent/types";
import { finalizeImageBuffer, loadImageBuffer, newImageId } from "./images";

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function output(ctx: ToolContext, bytes: Buffer, label: string, design?: unknown): Promise<{ text: string; images: ProducedImage[] }> {
  const id = newImageId();
  const dims = await sizeOf(bytes);
  ctx.emit({ type: "image_pending", id, width: dims.width, height: dims.height });
  const img = await finalizeImageBuffer(ctx, id, bytes, label, dims, design);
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
    const base = await loadImageBuffer(ctx, String(a.image_id));
    const short = Math.min(...Object.values(await sizeOf(base)));
    const bg = a.background as { color?: string; opacity?: number; padding_pct?: number; radius?: number } | undefined;
    const out = await addText(base, {
      text: String(a.text ?? "").replace(/\\n/g, "\n"),
      font: a.font,
      weight: a.weight,
      size: num(a.size_pct) ? (short * (num(a.size_pct) as number)) / 100 : undefined,
      color: str(a.color),
      strokeColor: str(a.stroke_color),
      strokeWidth: num(a.stroke_width),
      shadow: a.shadow === true,
      background: bg ? { color: bg.color, opacity: bg.opacity, paddingPct: bg.padding_pct, radius: bg.radius } : null,
      maxWidthPct: num(a.max_width_pct),
      align: a.align === "left" || a.align === "right" ? a.align : "center",
      anchor: (str(a.anchor) as never) ?? "auto",
      marginPct: num(a.margin_pct),
    });
    return output(ctx, out, `text: ${String(a.text).slice(0, 80)}`);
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
    const [base, top] = await Promise.all([loadImageBuffer(ctx, String(a.image_id)), loadImageBuffer(ctx, String(a.overlay_id))]);
    const out = await overlay(base, top, {
      anchor: (str(a.anchor) as never) ?? "bottom-right",
      scalePct: num(a.scale_pct),
      opacity: num(a.opacity),
      marginPct: num(a.margin_pct),
      radiusPct: num(a.radius_pct),
    });
    return output(ctx, out, "overlay");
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
    const base = await loadImageBuffer(ctx, String(a.image_id));
    const out = await adjust(base, {
      brightness: num(a.brightness),
      contrast: num(a.contrast),
      saturation: num(a.saturation),
      hue: num(a.hue),
      blur: num(a.blur),
      sharpen: a.sharpen === true,
      grayscale: a.grayscale === true,
      sepia: a.sepia === true,
    });
    return output(ctx, out, "adjusted");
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
    const base = await loadImageBuffer(ctx, String(a.image_id));
    const out = await cropResize(base, {
      preset: str(a.preset),
      width: num(a.width),
      height: num(a.height),
      fit: (str(a.fit) as never) ?? "cover",
      focus: (str(a.focus) as never) ?? "attention",
      background: str(a.background),
    });
    return output(ctx, out, `resized ${str(a.preset) ?? ""}`);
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
    const base = await loadImageBuffer(ctx, String(a.image_id));
    const out = await addShape(base, {
      shape: a.shape as never,
      color: str(a.color),
      toColor: str(a.to_color),
      opacity: num(a.opacity),
      anchor: str(a.anchor) as never,
      widthPct: num(a.width_pct),
      heightPct: num(a.height_pct),
      radiusPct: num(a.radius_pct),
      thicknessPct: num(a.thickness_pct),
    });
    return output(ctx, out, String(a.shape));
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

export const designComposeTool: Tool = {
  name: "design_compose",
  description:
    "Build a layered design like a Canva page: posters, social posts, ads, invitations, thumbnails, menus. " +
    "Set width/height (px), a background (color, gradient to_color, or image_id), then layers in order: " +
    "image layers (image_id, x_pct, y_pct, width_pct, height_pct, fit, radius_pct, opacity), " +
    "rect layers (anchor, width_pct, height_pct, color, to_color for gradient, opacity, radius_pct), " +
    "text layers (text, anchor, font cairo|tajawal|amiri, weight, size_pct, color, stroke_color, shadow, background {color, opacity}, max_width_pct, align). " +
    "To change a design later, call design_compose again with the previous spec (shown in the chat) edited — do not regenerate the pictures. " +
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
        items: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["image", "text", "rect"] },
            image_id: { type: "string" },
            text: { type: "string" },
            x_pct: { type: "number" }, y_pct: { type: "number" }, width_pct: { type: "number" }, height_pct: { type: "number" },
            fit: { type: "string", enum: ["cover", "contain"] },
            radius_pct: { type: "number" }, opacity: { type: "number" },
            anchor: { type: "string", enum: ANCHORS },
            font: { type: "string", enum: ["cairo", "tajawal", "amiri"] },
            weight: { type: "string", enum: ["regular", "bold", "black"] },
            size_pct: { type: "number" }, color: { type: "string" }, to_color: { type: "string" }, stroke_color: { type: "string" },
            shadow: { type: "boolean" },
            background: { type: "object", properties: { color: { type: "string" }, opacity: { type: "number" } }, additionalProperties: false },
            max_width_pct: { type: "number" }, align: { type: "string", enum: ["left", "center", "right"] }, margin_pct: { type: "number" },
          },
          required: ["type"],
          additionalProperties: false,
        },
      },
    },
    required: ["width", "height", "layers"],
    additionalProperties: false,
  },
  preview: (a) => `${a.width}×${a.height}, ${Array.isArray(a.layers) ? a.layers.length : 0} layers`,
  async run(a, ctx) {
    const spec = a as unknown as DesignSpec;
    for (const l of spec.layers ?? []) {
      if (l.type === "text" && !str((l as { text?: unknown }).text)) throw new Error("Every text layer needs text.");
      if (l.type === "image" && !str((l as { image_id?: unknown }).image_id)) throw new Error("Every image layer needs image_id.");
    }
    const out = await renderDesign(spec, (id) => loadImageBuffer(ctx, id));
    return output(ctx, out, "design", spec);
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
  viewImageTool,
];
