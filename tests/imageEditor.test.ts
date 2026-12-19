import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { addShape, addText, adjust, calmestBand, collage, cropResize, overlay, parseColor, placeBox, renderDesign, sizeOf } from "@/lib/image/editor";

const base = readFileSync("tests/fixtures/apple.webp");

describe("image editor", () => {
  it("writes Arabic text with every styling option", async () => {
    const out = await addText(base, {
      text: "عصير برتقال «طازج» — 15 جنيه & أكثر <جديد>",
      font: "cairo",
      weight: "black",
      color: "#ffffffcc",
      strokeColor: "#000000",
      strokeWidth: 3,
      shadow: true,
      background: { color: "#000000", opacity: 0.5 },
      anchor: "top",
    });
    const before = await sizeOf(base);
    expect(await sizeOf(out)).toEqual(before);
    const diff = (await sharp(out).stats()).channels[0].mean - (await sharp(base).stats()).channels[0].mean;
    expect(Math.abs(diff)).toBeGreaterThan(0.5);
  });

  it("supports every font and auto placement/color", async () => {
    for (const font of ["cairo", "tajawal", "amiri"]) {
      await expect(addText(base, { text: "زميل Zamil", font, anchor: "auto", color: "auto" })).resolves.toBeInstanceOf(Buffer);
    }
    expect(["top", "center", "bottom"]).toContain(await calmestBand(base));
  });

  it("crops to presets, adjusts, overlays, draws shapes and makes collages", async () => {
    expect(await sizeOf(await cropResize(base, { preset: "story" }))).toEqual({ width: 1080, height: 1920 });
    expect(await sizeOf(await cropResize(base, { width: 300, height: 200, fit: "contain" }))).toEqual({ width: 300, height: 200 });
    await adjust(base, { brightness: 1.2, contrast: 1.3, saturation: 0.5, blur: 2, grayscale: true, sepia: true, sharpen: true, hue: 30 });
    await overlay(base, base, { anchor: "bottom-right", scalePct: 25, opacity: 0.7, radiusPct: 20 });
    for (const shape of ["rect", "gradient", "border", "rounded_corners", "vignette"] as const) {
      await addShape(base, { shape, color: "#ff0000", toColor: "#000000", opacity: 0.6, radiusPct: 10 });
    }
    expect(await sizeOf(await collage([base, base, base], { columns: 2, cellWidth: 200, gapPct: 5 }))).toEqual({ width: 2 * 200 + 3 * 10, height: 2 * 200 + 3 * 10 });
  });

  it("renders a layered design and reuses images by id", async () => {
    const out = await renderDesign(
      {
        width: 600,
        height: 750,
        background: { color: "#f5f0e1", to_color: "#ffffff" },
        layers: [
          { type: "image", image_id: "img_a", x_pct: 10, y_pct: 20, width_pct: 80, height_pct: 50, radius_pct: 8 },
          { type: "rect", anchor: "bottom", height_pct: 20, color: "#000000", opacity: 0.6 },
          { type: "text", text: "فريش", anchor: "top", size_pct: 12, font: "cairo", weight: "black", color: "#e65100" },
          { type: "text", text: "15 جنيه فقط", anchor: "bottom", size_pct: 7, color: "#ffffff" },
        ],
      },
      async (id) => {
        expect(id).toBe("img_a");
        return base;
      },
    );
    expect(await sizeOf(out)).toEqual({ width: 600, height: 750 });
  });

  it("parses colors and places boxes inside the canvas", () => {
    expect(parseColor("white")).toEqual({ hex: "#ffffff", alpha: 1 });
    expect(parseColor("#0008").alpha).toBeCloseTo(0.533, 2);
    expect(parseColor("not-a-color", "#123456").hex).toBe("#123456");
    expect(placeBox({ width: 100, height: 100 }, { width: 50, height: 20 }, "bottom-right", 5)).toEqual({ left: 45, top: 75 });
    expect(placeBox({ width: 100, height: 100 }, { width: 200, height: 20 }, "center", 5).left).toBe(0);
  });
});

describe("unsupported glyphs", () => {
  it("strips emoji and pictographs but keeps Arabic, digits and punctuation", async () => {
    const { stripUnsupported } = await import("@/lib/image/editor");
    expect(stripUnsupported("عرض 🔥 خاص ✓ 50% — الآن!")).toBe("عرض خاص 50% — الآن!");
    expect(stripUnsupported("👋")).toBe("");
  });
});
