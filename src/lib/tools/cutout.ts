/** remove_background: cuts people out of a photo with a small model that runs in the user's browser. */
import type { Tool } from "@/lib/agent/types";
import { askBrowser } from "./clientTool";
import { finalizeImageBuffer, loadImageBuffer, newImageId } from "./images";

export const removeBackgroundTool = (uid: string): Tool => ({
  name: "remove_background",
  description:
    "Cut the person or people out of a photo: a transparent picture to place on a design, scene or new background. Made for people; for a product or object use edit_image. Runs on the user's device (about 20 MB the first time).",
  maxCallsPerTurn: 3,
  parameters: { type: "object", properties: { image_id: { type: "string" } }, required: ["image_id"], additionalProperties: false },
  async run(a, ctx) {
    const sharp = (await import("sharp")).default;
    const small = await sharp(await loadImageBuffer(ctx, String(a.image_id), "ingredient")).rotate().resize(1400, 1400, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    const r = await askBrowser(uid, { code: "", kind: "cutout", image: `data:image/jpeg;base64,${small.toString("base64")}` }, ctx, 85_000);
    const out = r?.ok ? r.files?.[0] : undefined;
    if (!out) throw new Error(`This device couldn't cut the picture out${r?.stderr ? ` (${r.stderr})` : ""}. Use edit_image instead and say so.`);
    const buf = Buffer.from(out.base64, "base64");
    const m = await sharp(buf).metadata();
    const image = await finalizeImageBuffer(ctx, newImageId(), buf, "background removed", { width: m.width ?? 800, height: m.height ?? 800 });
    // On grey, so the model sees the edges.
    const seen = await sharp(buf).flatten({ background: "#7f7f7f" }).resize(640, 640, { fit: "inside" }).jpeg({ quality: 78 }).toBuffer();
    return { text: `Done: ${image.id} has a transparent background (shown to you on grey). If the cut is poor, say it honestly and offer edit_image.`, images: [image], viewImages: [`data:image/jpeg;base64,${seen.toString("base64")}`] };
  },
});
