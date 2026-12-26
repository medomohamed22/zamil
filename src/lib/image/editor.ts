/**
 * Deterministic image editor (Photoshop-like operations) on top of sharp.
 *
 * Every operation takes image bytes and returns new PNG bytes; nothing
 * here calls a model, so edits are exact, fast and free. Text is rendered
 * with Pango (via sharp) using bundled Arabic/Latin fonts, so Arabic is
 * shaped and laid out right-to-left correctly — unlike text drawn by an
 * image model.
 */

import path from "node:path";
import sharp, { type OverlayOptions } from "sharp";

/* ------------------------------- Fonts ------------------------------- */

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");

export const FONTS = {
  cairo: { regular: ["Cairo-Regular.ttf", "Cairo"], bold: ["Cairo-Bold.ttf", "Cairo Bold"], black: ["Cairo-ExtraBold.ttf", "Cairo ExtraBold"] },
  tajawal: { regular: ["Tajawal-Regular.ttf", "Tajawal"], bold: ["Tajawal-Bold.ttf", "Tajawal Bold"], black: ["Tajawal-Bold.ttf", "Tajawal Bold"] },
  amiri: { regular: ["Amiri-Regular.ttf", "Amiri"], bold: ["Amiri-Regular.ttf", "Amiri Bold"], black: ["Amiri-Regular.ttf", "Amiri Bold"] },
} as const;
export type FontName = keyof typeof FONTS;
export type FontWeight = "regular" | "bold" | "black";

export function fontOf(name: unknown, weight: unknown): { file: string; family: string } {
  const f = FONTS[(typeof name === "string" && name in FONTS ? name : "cairo") as FontName];
  const w = (typeof weight === "string" && weight in f ? weight : "bold") as FontWeight;
  const [file, family] = f[w];
  return { file: path.join(FONT_DIR, file), family };
}

/* ------------------------------ Helpers ------------------------------ */

export interface Size {
  width: number;
  height: number;
}

export async function sizeOf(img: Buffer): Promise<Size> {
  const m = await sharp(img).metadata();
  // Respect EXIF rotation.
  const rotated = (m.orientation ?? 1) >= 5;
  return { width: (rotated ? m.height : m.width) ?? 0, height: (rotated ? m.width : m.height) ?? 0 };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Accepts #rgb, #rrggbb, #rrggbbaa or a few names; returns #rrggbb + alpha 0..1. */
export function parseColor(input: unknown, fallback = "#ffffff"): { hex: string; alpha: number } {
  const names: Record<string, string> = {
    white: "#ffffff", black: "#000000", red: "#e53935", green: "#43a047", blue: "#1e88e5", yellow: "#fdd835",
    orange: "#fb8c00", purple: "#8e24aa", pink: "#d81b60", gray: "#757575", grey: "#757575", gold: "#d4af37",
    brown: "#6d4c41", navy: "#1a237e", beige: "#f5f0e1", transparent: "#00000000",
  };
  let s = typeof input === "string" ? input.trim().toLowerCase() : "";
  s = names[s] ?? s;
  let m = /^#?([0-9a-f]{3,4})$/.exec(s);
  if (m) s = `#${[...m[1]].map((c) => c + c).join("")}`;
  m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (!m) return input === undefined ? parseColor(fallback) : parseColor(fallback);
  return { hex: `#${m[1]}`, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 };
}

/** The bundled fonts have no emoji/pictograph glyphs (servers have no emoji
 * font either), so those would render as boxes: strip them. */
export function stripUnsupported(text: string): string {
  return text
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{2190}-\u{21FF}\u{2300}-\u{23FF}]/gu, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function escapeMarkup(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export type Anchor =
  | "top" | "center" | "bottom" | "left" | "right"
  | "top-left" | "top-right" | "bottom-left" | "bottom-right";

export const ANCHORS: Anchor[] = ["top", "center", "bottom", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"];

export function anchorOf(v: unknown, fallback: Anchor = "bottom"): Anchor {
  return typeof v === "string" && (ANCHORS as string[]).includes(v) ? (v as Anchor) : fallback;
}

/** Top-left corner for a box of size `box` placed at `anchor` inside `canvas` with `margin`. */
export function placeBox(canvas: Size, box: Size, anchor: Anchor, margin: number): { left: number; top: number } {
  const h = anchor.includes("left") ? "l" : anchor.includes("right") ? "r" : "c";
  const v = anchor.startsWith("top") ? "t" : anchor.startsWith("bottom") ? "b" : "c";
  const left = h === "l" ? margin : h === "r" ? canvas.width - box.width - margin : (canvas.width - box.width) / 2;
  const top = v === "t" ? margin : v === "b" ? canvas.height - box.height - margin : (canvas.height - box.height) / 2;
  return {
    left: Math.round(clamp(left, 0, Math.max(0, canvas.width - box.width))),
    top: Math.round(clamp(top, 0, Math.max(0, canvas.height - box.height))),
  };
}

/** Rounded rectangle as an RGBA PNG. */
async function rectPng(size: Size, color: string, opacity: number, radius: number, gradient?: { to: string; direction: "vertical" | "horizontal" }): Promise<Buffer> {
  const c = parseColor(color, "#000000");
  const fill = gradient ? "url(#g)" : c.hex;
  const defs = gradient
    ? `<defs><linearGradient id="g" x1="0" y1="0" x2="${gradient.direction === "horizontal" ? 1 : 0}" y2="${gradient.direction === "vertical" ? 1 : 0}"><stop offset="0" stop-color="${c.hex}" stop-opacity="${opacity * c.alpha}"/><stop offset="1" stop-color="${parseColor(gradient.to, "#000000").hex}" stop-opacity="${opacity}"/></linearGradient></defs>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}">${defs}<rect x="0" y="0" width="${size.width}" height="${size.height}" rx="${radius}" ry="${radius}" fill="${fill}" ${gradient ? "" : `fill-opacity="${opacity * c.alpha}"`}/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** Mean luminance (0..255) of a region. */
async function regionLuma(img: Buffer, region: { left: number; top: number; width: number; height: number }): Promise<number> {
  const s = await sharp(img).extract(region).greyscale().stats();
  return s.channels[0].mean;
}

/**
 * Pick the calmest horizontal band (top / center / bottom) for text: the
 * one with the lowest luminance spread, preferring top/bottom.
 */
export async function calmestBand(img: Buffer): Promise<Anchor> {
  const { width, height } = await sizeOf(img);
  const small = await sharp(img).rotate().resize(120, Math.max(30, Math.round((120 * height) / width)), { fit: "fill" }).greyscale().toBuffer();
  const sh = await sizeOf(small);
  const band = Math.floor(sh.height / 3);
  const score = async (top: number) => (await sharp(small).extract({ left: 0, top, width: sh.width, height: band }).stats()).channels[0].stdev;
  const [t, c, b] = await Promise.all([score(0), score(band), score(sh.height - band)]);
  const best = Math.min(t, b * 1.0, c * 1.25);
  return best === t ? "top" : best === b ? "bottom" : "center";
}

/* -------------------------------- Text -------------------------------- */

export interface TextOptions {
  text: string;
  font?: unknown;
  weight?: unknown;
  /** Font size in px; default ~7% of the shorter side. */
  size?: number;
  /** "auto" picks white or near-black from the background under the text. */
  color?: string;
  /** Max text width as % of image width (default 85). */
  maxWidthPct?: number;
  align?: "left" | "center" | "right";
  anchor?: Anchor | "auto";
  /** Margin from the edges as % of the shorter side (default 5). */
  marginPct?: number;
  strokeColor?: string;
  strokeWidth?: number;
  shadow?: boolean;
  background?: { color?: string; opacity?: number; paddingPct?: number; radius?: number } | null;
  lineSpacing?: number;
}

export async function renderTextLayer(text: string, fontFile: string, family: string, sizePx: number, color: string, maxWidth: number, align: "left" | "center" | "right", lineSpacing: number): Promise<Buffer> {
  const c = parseColor(color, "#ffffff");
  const alpha = Math.round(c.alpha * 65535);
  return sharp({
    text: {
      text: `<span foreground="${c.hex}" fgalpha="${alpha}">${escapeMarkup(text)}</span>`,
      fontfile: fontFile,
      font: `${family} ${Math.max(6, Math.round(sizePx))}`,
      width: Math.max(10, Math.round(maxWidth)),
      align,
      rgba: true,
      dpi: 72,
      wrap: "word-char",
      spacing: Math.round(lineSpacing),
    },
  })
    .png()
    .toBuffer();
}

export async function addText(base: Buffer, o: TextOptions): Promise<Buffer> {
  return (await addTextBox(base, o)).image;
}

/** Same as addText, and also returns where the text box landed (for stacking). */
export async function addTextBox(base: Buffer, o: TextOptions & { offsetY?: number }): Promise<{ image: Buffer; box: { left: number; top: number; width: number; height: number } }> {
  const img = await sharp(base).rotate().png().toBuffer();
  const canvas = await sizeOf(img);
  const short = Math.min(canvas.width, canvas.height);
  const text = stripUnsupported(o.text).slice(0, 600);
  if (!text) throw new Error("Text is empty (emoji and symbols are not supported in image text).");
  const { file, family } = fontOf(o.font, o.weight);
  const sizePx = clamp(o.size && o.size > 0 ? o.size : short * 0.07, 8, short * 0.4);
  const maxWidth = (canvas.width * clamp(o.maxWidthPct ?? 85, 10, 100)) / 100;
  const align = o.align ?? "center";
  const margin = (short * clamp(o.marginPct ?? 5, 0, 40)) / 100;
  const lineSpacing = o.lineSpacing ?? Math.round(sizePx * 0.25);

  // Measure with a neutral color first to place the box.
  const probe = await renderTextLayer(text, file, family, sizePx, "#ffffff", maxWidth, align, lineSpacing);
  const t = await sizeOf(probe);
  const stroke = clamp(o.strokeWidth ?? 0, 0, 20);
  const bg = o.background ?? null;
  const pad = bg ? (sizePx * clamp(bg.paddingPct ?? 40, 0, 200)) / 100 : 0;
  const box: Size = { width: Math.min(canvas.width, Math.round(t.width + 2 * (pad + stroke))), height: Math.min(canvas.height, Math.round(t.height + 2 * (pad + stroke))) };
  const anchor: Anchor = o.anchor === "auto" || o.anchor === undefined ? await calmestBand(img) : o.anchor;
  const placed = placeBox(canvas, box, anchor, margin);
  const pos = { left: placed.left, top: Math.round(clamp(placed.top + (o.offsetY ?? 0), 0, Math.max(0, canvas.height - box.height))) };

  // Auto color: light text on dark areas and vice versa.
  let color = o.color ?? "auto";
  let strokeColor = o.strokeColor;
  if (color === "auto") {
    const luma = bg ? (parseColor(bg.color, "#000000").hex === "#ffffff" ? 255 : 0) : await regionLuma(img, { ...pos, width: box.width, height: box.height });
    color = luma > 150 ? "#111111" : "#ffffff";
    if (!bg && stroke === 0 && strokeColor === undefined) strokeColor = luma > 150 ? "#ffffff" : "#000000";
  }

  const layers: OverlayOptions[] = [];
  if (bg) {
    layers.push({ input: await rectPng(box, bg.color ?? "#000000", clamp(bg.opacity ?? 0.55, 0, 1), bg.radius ?? Math.round(sizePx * 0.3)), left: pos.left, top: pos.top });
  }
  const tx = Math.round(pos.left + (box.width - t.width) / 2);
  const ty = Math.round(pos.top + (box.height - t.height) / 2);
  if (o.shadow) {
    const sh = await renderTextLayer(text, file, family, sizePx, "#000000b3", maxWidth, align, lineSpacing);
    const blurred = await sharp(sh).blur(Math.max(1, sizePx * 0.06)).png().toBuffer();
    const off = Math.max(1, Math.round(sizePx * 0.05));
    layers.push({ input: blurred, left: Math.min(canvas.width - 1, tx + off), top: Math.min(canvas.height - 1, ty + off) });
  }
  const effectiveStroke = stroke || (strokeColor ? Math.max(1, Math.round(sizePx * 0.04)) : 0);
  if (effectiveStroke > 0) {
    const outline = await renderTextLayer(text, file, family, sizePx, strokeColor ?? "#000000", maxWidth, align, lineSpacing);
    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const a = (2 * Math.PI * i) / steps;
      const dx = Math.round(Math.cos(a) * effectiveStroke);
      const dy = Math.round(Math.sin(a) * effectiveStroke);
      layers.push({ input: outline, left: clamp(tx + dx, 0, canvas.width - 1), top: clamp(ty + dy, 0, canvas.height - 1) });
    }
  }
  const finalText = await renderTextLayer(text, file, family, sizePx, color, maxWidth, align, lineSpacing);
  layers.push({ input: finalText, left: tx, top: ty });
  return { image: await fitLayers(img, canvas, layers), box: { ...pos, ...box } };
}

/** sharp refuses overlays larger than the base: crop each layer to fit. */
async function fitLayers(img: Buffer, canvas: Size, layers: OverlayOptions[]): Promise<Buffer> {
  const safe: OverlayOptions[] = [];
  for (const l of layers) {
    const input = l.input as Buffer;
    const s = await sizeOf(input);
    const left = l.left ?? 0;
    const top = l.top ?? 0;
    const w = Math.min(s.width, canvas.width - left);
    const h = Math.min(s.height, canvas.height - top);
    if (w <= 0 || h <= 0) continue;
    safe.push({ ...l, input: w === s.width && h === s.height ? input : await sharp(input).extract({ left: 0, top: 0, width: w, height: h }).png().toBuffer() });
  }
  return sharp(img).composite(safe).png().toBuffer();
}

/* ------------------------------ Adjust ------------------------------ */

export interface AdjustOptions {
  /** Multipliers around 1 (0.5 = half, 1.5 = +50%). */
  brightness?: number;
  saturation?: number;
  contrast?: number;
  /** Degrees. */
  hue?: number;
  blur?: number;
  sharpen?: boolean;
  grayscale?: boolean;
  sepia?: boolean;
}

export async function adjust(base: Buffer, o: AdjustOptions): Promise<Buffer> {
  let p = sharp(base).rotate();
  const modulate: { brightness?: number; saturation?: number; hue?: number } = {};
  if (o.brightness !== undefined) modulate.brightness = clamp(o.brightness, 0.1, 3);
  if (o.saturation !== undefined) modulate.saturation = clamp(o.saturation, 0, 3);
  if (o.hue !== undefined) modulate.hue = Math.round(o.hue) % 360;
  if (Object.keys(modulate).length) p = p.modulate(modulate);
  if (o.contrast !== undefined) {
    const k = clamp(o.contrast, 0.2, 3);
    p = p.linear(k, -(128 * k) + 128);
  }
  if (o.blur && o.blur > 0) p = p.blur(clamp(o.blur, 0.3, 50));
  if (o.sharpen) p = p.sharpen();
  if (o.grayscale) p = p.grayscale();
  if (o.sepia) p = p.recomb([[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]);
  return p.png().toBuffer();
}

/* --------------------------- Crop / resize --------------------------- */

export const PRESETS: Record<string, Size> = {
  instagram_post: { width: 1080, height: 1080 },
  instagram_portrait: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  youtube_thumbnail: { width: 1280, height: 720 },
  facebook_cover: { width: 1640, height: 624 },
  twitter_post: { width: 1600, height: 900 },
  linkedin_post: { width: 1200, height: 627 },
  whatsapp_status: { width: 1080, height: 1920 },
  a4_portrait: { width: 1240, height: 1754 },
};

export async function cropResize(
  base: Buffer,
  o: { preset?: string; width?: number; height?: number; fit?: "cover" | "contain" | "fill"; focus?: "center" | "attention" | "entropy"; background?: string },
): Promise<Buffer> {
  const preset = o.preset && PRESETS[o.preset] ? PRESETS[o.preset] : null;
  const width = preset?.width ?? (o.width ? Math.round(clamp(o.width, 16, 4096)) : undefined);
  const height = preset?.height ?? (o.height ? Math.round(clamp(o.height, 16, 4096)) : undefined);
  if (!width && !height) throw new Error("Give a preset or a width/height.");
  const bg = parseColor(o.background, "#ffffff");
  return sharp(base)
    .rotate()
    .resize({
      width,
      height,
      fit: o.fit ?? "cover",
      position: o.focus === "attention" ? sharp.strategy.attention : o.focus === "entropy" ? sharp.strategy.entropy : "centre",
      background: { r: parseInt(bg.hex.slice(1, 3), 16), g: parseInt(bg.hex.slice(3, 5), 16), b: parseInt(bg.hex.slice(5, 7), 16), alpha: bg.alpha },
    })
    .png()
    .toBuffer();
}

/* ------------------------------ Overlay ------------------------------ */

async function withOpacity(img: Buffer, opacity: number): Promise<Buffer> {
  if (opacity >= 1) return sharp(img).ensureAlpha().png().toBuffer();
  const a = Math.round(clamp(opacity, 0, 1) * 255);
  return sharp(img)
    .ensureAlpha()
    .composite([{ input: Buffer.from([255, 255, 255, a]), raw: { width: 1, height: 1, channels: 4 }, tile: true, blend: "dest-in" }])
    .png()
    .toBuffer();
}

async function roundCorners(img: Buffer, radius: number): Promise<Buffer> {
  if (radius <= 0) return img;
  const s = await sizeOf(img);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s.width}" height="${s.height}"><rect width="${s.width}" height="${s.height}" rx="${radius}" ry="${radius}"/></svg>`);
  return sharp(img).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
}

export async function overlay(
  base: Buffer,
  top: Buffer,
  o: { anchor?: Anchor; scalePct?: number; opacity?: number; marginPct?: number; radiusPct?: number },
): Promise<Buffer> {
  const img = await sharp(base).rotate().png().toBuffer();
  const canvas = await sizeOf(img);
  const w = Math.round((canvas.width * clamp(o.scalePct ?? 20, 2, 100)) / 100);
  let layer: Buffer = await sharp(top).rotate().resize({ width: w, height: canvas.height, fit: "inside" }).png().toBuffer();
  const ls = await sizeOf(layer);
  layer = await roundCorners(layer, Math.round((Math.min(ls.width, ls.height) * clamp(o.radiusPct ?? 0, 0, 50)) / 100));
  layer = await withOpacity(layer, o.opacity ?? 1);
  const margin = (Math.min(canvas.width, canvas.height) * clamp(o.marginPct ?? 4, 0, 40)) / 100;
  const pos = placeBox(canvas, ls, o.anchor ?? "bottom-right", margin);
  return fitLayers(img, canvas, [{ input: layer, ...pos }]);
}

/* ------------------------------- Shapes ------------------------------- */

export interface ShapeOptions {
  shape: "rect" | "gradient" | "border" | "rounded_corners" | "vignette";
  color?: string;
  toColor?: string;
  opacity?: number;
  /** For rect / gradient: anchor and size in % of the image. */
  anchor?: Anchor;
  widthPct?: number;
  heightPct?: number;
  radiusPct?: number;
  /** Border thickness in % of the shorter side. */
  thicknessPct?: number;
}

export async function addShape(base: Buffer, o: ShapeOptions): Promise<Buffer> {
  const img = await sharp(base).rotate().png().toBuffer();
  const canvas = await sizeOf(img);
  const short = Math.min(canvas.width, canvas.height);
  if (o.shape === "rounded_corners") {
    return roundCorners(img, Math.round((short * clamp(o.radiusPct ?? 6, 1, 50)) / 100));
  }
  if (o.shape === "border") {
    const t = Math.max(1, Math.round((short * clamp(o.thicknessPct ?? 2, 0.2, 20)) / 100));
    const c = parseColor(o.color, "#ffffff");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}"><rect x="${t / 2}" y="${t / 2}" width="${canvas.width - t}" height="${canvas.height - t}" fill="none" stroke="${c.hex}" stroke-opacity="${clamp(o.opacity ?? 1, 0, 1)}" stroke-width="${t}"/></svg>`;
    return sharp(img).composite([{ input: Buffer.from(svg) }]).png().toBuffer();
  }
  if (o.shape === "vignette") {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}"><defs><radialGradient id="v" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="${clamp(o.opacity ?? 0.6, 0, 1)}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#v)"/></svg>`;
    return sharp(img).composite([{ input: Buffer.from(svg) }]).png().toBuffer();
  }
  const size: Size = {
    width: Math.max(1, Math.round((canvas.width * clamp(o.widthPct ?? 100, 1, 100)) / 100)),
    height: Math.max(1, Math.round((canvas.height * clamp(o.heightPct ?? 25, 1, 100)) / 100)),
  };
  const anchor = o.anchor ?? "bottom";
  const rect =
    o.shape === "gradient"
      ? await rectPng(size, o.color ?? "#00000000", clamp(o.opacity ?? 0.8, 0, 1), 0, {
          to: o.toColor ?? "#000000",
          direction: "vertical",
        })
      : await rectPng(size, o.color ?? "#000000", clamp(o.opacity ?? 0.5, 0, 1), Math.round((Math.min(size.width, size.height) * clamp(o.radiusPct ?? 0, 0, 50)) / 100));
  const pos = placeBox(canvas, size, anchor, 0);
  return fitLayers(img, canvas, [{ input: rect, ...pos }]);
}

/* ------------------------------ Collage ------------------------------ */

export async function collage(
  images: Buffer[],
  o: { columns?: number; cellWidth?: number; gapPct?: number; background?: string; radiusPct?: number },
): Promise<Buffer> {
  if (images.length < 2) throw new Error("A collage needs at least 2 images.");
  const cols = clamp(o.columns ?? (images.length <= 4 ? 2 : 3), 1, 6);
  const rows = Math.ceil(images.length / cols);
  const cell = clamp(o.cellWidth ?? 540, 120, 1200);
  const gap = Math.round((cell * clamp(o.gapPct ?? 2, 0, 20)) / 100);
  const width = cols * cell + (cols + 1) * gap;
  const height = rows * cell + (rows + 1) * gap;
  const bg = parseColor(o.background, "#ffffff");
  const tiles = await Promise.all(
    images.map(async (b) => roundCorners(await sharp(b).rotate().resize(cell, cell, { fit: "cover", position: sharp.strategy.attention }).png().toBuffer(), Math.round((cell * clamp(o.radiusPct ?? 0, 0, 50)) / 100))),
  );
  return sharp({ create: { width, height, channels: 4, background: bg.hex } })
    .composite(tiles.map((input, i) => ({ input, left: gap + (i % cols) * (cell + gap), top: gap + Math.floor(i / cols) * (cell + gap) })))
    .png()
    .toBuffer();
}

/* ------------------------------ Designs ------------------------------ */

export type DesignLayer =
  | { type: "image"; image_id: string; x_pct?: number; y_pct?: number; width_pct?: number; height_pct?: number; fit?: "cover" | "contain"; radius_pct?: number; opacity?: number }
  | { type: "text"; text: string; anchor?: Anchor; font?: string; weight?: string; size_pct?: number; color?: string; stroke_color?: string; stroke_width?: number; shadow?: boolean; background?: { color?: string; opacity?: number; padding_pct?: number; radius?: number }; max_width_pct?: number; align?: "left" | "center" | "right"; margin_pct?: number }
  | { type: "rect"; anchor?: Anchor; width_pct?: number; height_pct?: number; color?: string; to_color?: string; opacity?: number; radius_pct?: number }
  /** A picture placed by its corner, its height following its shape (a logo). */
  | { type: "logo"; image_id: string; anchor?: Anchor; scale_pct?: number; opacity?: number; margin_pct?: number; radius_pct?: number }
  /** Over everything below it. */
  | { type: "effect"; effect: "border" | "rounded_corners" | "vignette"; color?: string; opacity?: number; radius_pct?: number; thickness_pct?: number }
  | { type: "adjust"; brightness?: number; contrast?: number; saturation?: number; hue?: number; blur?: number; sharpen?: boolean; grayscale?: boolean; sepia?: boolean };

export interface DesignSpec {
  width: number;
  height: number;
  background?: { color?: string; to_color?: string; image_id?: string; fit?: "cover" | "contain" | "fill"; focus?: "center" | "attention" | "entropy" };
  layers: DesignLayer[];
}

/**
 * Render a layered design (like a Canva page). The spec is kept with the
 * image, so a follow-up ("make the title bigger") edits one layer and
 * re-renders, instead of regenerating the picture.
 */
export async function renderDesign(spec: DesignSpec, loadImage: (id: string) => Promise<Buffer>): Promise<Buffer> {
  const width = Math.round(clamp(spec.width, 64, 3000));
  const height = Math.round(clamp(spec.height, 64, 3000));
  const canvas: Size = { width, height };
  const bgc = parseColor(spec.background?.color, "#ffffff");
  let img: Buffer = await sharp({ create: { width, height, channels: 4, background: bgc.hex } }).png().toBuffer();
  if (spec.background?.to_color) {
    img = await sharp(img).composite([{ input: await rectPng(canvas, bgc.hex, 1, 0, { to: spec.background.to_color, direction: "vertical" }) }]).png().toBuffer();
  }
  if (spec.background?.image_id) {
    const bgImg = await sharp(await loadImage(spec.background.image_id)).rotate().resize(width, height, {
      fit: spec.background.fit ?? "cover",
      position: spec.background.focus === "center" ? "centre" : spec.background.focus === "entropy" ? sharp.strategy.entropy : spec.background.fit === "contain" ? "centre" : sharp.strategy.attention,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    }).png().toBuffer();
    img = await sharp(img).composite([{ input: bgImg }]).png().toBuffer();
  }
  // Text layers that share an anchor are stacked (top: downward, bottom: upward)
  // instead of being drawn on top of each other.
  const stack = new Map<string, number>();
  const gap = Math.round(Math.min(width, height) * 0.02);
  // Bottom-anchored text stacks upward, so reverse each run of them to keep
  // the reading order of the spec (first listed = highest on the page).
  const layers = spec.layers.slice(0, 30);
  for (let i = 0; i < layers.length; ) {
    const l = layers[i];
    const a = l.type === "text" ? (l.anchor ?? "center") : "";
    if (!a.startsWith("bottom")) {
      i++;
      continue;
    }
    let j = i;
    while (j < layers.length && layers[j].type === "text" && ((layers[j] as { anchor?: string }).anchor ?? "center") === a) j++;
    layers.splice(i, j - i, ...layers.slice(i, j).reverse());
    i = j;
  }
  for (const layer of layers) {
    if (layer.type === "rect") {
      img = await addShape(img, {
        shape: layer.to_color ? "gradient" : "rect",
        color: layer.color,
        toColor: layer.to_color,
        opacity: layer.opacity,
        anchor: layer.anchor,
        widthPct: layer.width_pct,
        heightPct: layer.height_pct,
        radiusPct: layer.radius_pct,
      });
    } else if (layer.type === "image") {
      const w = Math.round((width * clamp(layer.width_pct ?? 50, 1, 100)) / 100);
      const h = Math.round((height * clamp(layer.height_pct ?? 50, 1, 100)) / 100);
      let pic: Buffer = await sharp(await loadImage(layer.image_id)).rotate().resize(w, h, { fit: layer.fit ?? "cover", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      pic = await roundCorners(pic, Math.round((Math.min(w, h) * clamp(layer.radius_pct ?? 0, 0, 50)) / 100));
      pic = await withOpacity(pic, layer.opacity ?? 1);
      const left = Math.round((width * clamp(layer.x_pct ?? 25, 0, 100)) / 100);
      const top = Math.round((height * clamp(layer.y_pct ?? 25, 0, 100)) / 100);
      img = await fitLayers(img, canvas, [{ input: pic, left: Math.min(left, width - 1), top: Math.min(top, height - 1) }]);
    } else if (layer.type === "logo") {
      img = await overlay(img, await loadImage(layer.image_id), { anchor: layer.anchor ?? "bottom-right", scalePct: layer.scale_pct, opacity: layer.opacity, marginPct: layer.margin_pct, radiusPct: layer.radius_pct });
    } else if (layer.type === "effect") {
      img = await addShape(img, { shape: layer.effect, color: layer.color, opacity: layer.opacity, radiusPct: layer.radius_pct, thicknessPct: layer.thickness_pct });
    } else if (layer.type === "adjust") {
      img = await adjust(img, layer);
    } else if (layer.type === "text") {
      const anchor = layer.anchor ?? "center";
      const used = stack.get(anchor) ?? 0;
      const fromBottom = anchor.startsWith("bottom");
      const r = await addTextBox(img, {
        offsetY: fromBottom ? -used : used,
        text: layer.text,
        font: layer.font,
        weight: layer.weight,
        size: layer.size_pct ? (Math.min(width, height) * layer.size_pct) / 100 : undefined,
        color: layer.color,
        strokeColor: layer.stroke_color,
        strokeWidth: layer.stroke_width,
        shadow: layer.shadow,
        background: layer.background ? { color: layer.background.color, opacity: layer.background.opacity, paddingPct: layer.background.padding_pct, radius: layer.background.radius } : null,
        maxWidthPct: layer.max_width_pct,
        align: layer.align,
        anchor,
        marginPct: layer.margin_pct,
      });
      img = r.image;
      stack.set(anchor, used + r.box.height + gap);
    }
  }
  return img;
}
