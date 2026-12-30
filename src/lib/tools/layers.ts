/**
 * Every exact change to a picture (words, shapes, logo, light) is a layer over the clean picture, never paint
 * on it. So "change the words" later swaps one layer and draws again: free, and nothing else moves.
 */
import { isBeta } from "@/lib/edition";
import { renderDesign, sizeOf, type DesignLayer, type DesignSpec } from "@/lib/image/editor";
import type { ProducedImage, ToolContext } from "@/lib/agent/types";
import { finalizeImageBuffer, imageRef, loadImageBuffer, newImageId } from "./images";

/** Pictures are stored at most this large, so layers are drawn at the size people get. */
const MAX_SIDE = 1536;

/** A copy of an ingredient that is still there tomorrow (attached photos live only in the message). */
export async function lasting(ctx: ToolContext, id: string): Promise<string> {
  const ref = await imageRef(ctx, id);
  if (id.startsWith("img_")) {
    if (!(await ctx.made.image(id))) ctx.made.keepImage(id, { url: ref });
    return id;
  }
  const bytes = await loadImageBuffer(ctx, id);
  const copy = await finalizeImageBuffer(ctx, newImageId(), bytes, "original", await sizeOf(bytes));
  ctx.imageRefs.set(copy.id, copy.url);
  ctx.made.keepImage(copy.id, { url: copy.url });
  return copy.id;
}

/** The layers of a picture; a plain one becomes the background of a new design. */
export async function layersOf(ctx: ToolContext, id: string): Promise<DesignSpec> {
  const design = (await ctx.made.image(id))?.design as DesignSpec | undefined;
  if (design?.layers) return structuredClone(design);
  const { width, height } = await sizeOf(await loadImageBuffer(ctx, id));
  const k = Math.min(1, MAX_SIDE / Math.max(width, height));
  return { width: Math.round(width * k), height: Math.round(height * k), background: { image_id: await lasting(ctx, id) }, layers: [] };
}

export function describeLayers(spec: DesignSpec): string {
  if (!spec.layers.length) return `It has no layers: it is the clean picture.${isBeta() ? " To change words that are part of it: change_design_text (tool group workshop) with this picture's id." : ""}`;
  return `Its layers, bottom to top: ${spec.layers
    .map((l, i) => `${i + 1}. ${l.type}${l.type === "text" ? ` "${l.text.replace(/\s+/g, " ").slice(0, 60)}"` : l.type === "effect" ? ` ${l.effect}` : ""}`)
    .join("; ")}. Change any of them with edit_design.`;
}

/** Draw the design as a new picture. `from`: the picture it replaces (the user sees only the new one). */
export async function draw(ctx: ToolContext, spec: DesignSpec, label: string, from?: string): Promise<{ text: string; images: ProducedImage[] }> {
  if (from) {
    await imageRef(ctx, from);
    ctx.noteImageUse?.(from, "ingredient");
  }
  const id = newImageId();
  const bytes = await renderDesign(spec, (x) => loadImageBuffer(ctx, x));
  const dims = await sizeOf(bytes);
  ctx.emit({ type: "image_pending", id, ...dims });
  const image = await finalizeImageBuffer(ctx, id, bytes, label, dims, spec);
  const under = spec.background?.image_id && spec.layers.length ? ctx.imageRefs.get(spec.background.image_id) : undefined;
  return {
    text:
      `Done: new image ${id} (${dims.width}×${dims.height}). It is shown to the user. ${describeLayers(spec)} ` +
      "If the result matters (text placement, readability), call view_image to check it before replying.",
    images: [{ ...image, ...(under?.startsWith("https://") ? { clean: under } : {}) }],
  };
}

export async function addLayer(ctx: ToolContext, id: string, layer: DesignLayer, label: string) {
  const spec = await layersOf(ctx, id);
  // Light and colour belong to the picture, under its words.
  if (layer.type === "adjust") spec.layers.splice(spec.layers.findLastIndex((l) => l.type === "adjust") + 1, 0, layer);
  else spec.layers.push(layer);
  return draw(ctx, spec, label, id);
}
