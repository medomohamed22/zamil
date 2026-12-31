// The second program for photoshop files: reads what the first one wrote ("read"), and makes new layered files ("make").
const fs = require("fs");
const path = [process.env.ZAMIL_NODE, "/opt/zamil/node_modules"].filter(Boolean);
const need = (m) => require(require.resolve(m, { paths: path.map((p) => p.replace(/\/node_modules$/, "")) }));
const { createCanvas, loadImage } = need("@napi-rs/canvas");
const { readPsd, writePsdBuffer, initializeCanvas } = need("ag-psd");
initializeCanvas(createCanvas);

const [, , cmd, file, out] = process.argv;

if (cmd === "read") {
  const p = readPsd(fs.readFileSync(file), { skipLayerImageData: true, skipCompositeImageData: true, skipThumbnail: true });
  const all = [];
  const walk = (l) => (l ?? []).forEach((x) => (all.push(x), walk(x.children)));
  walk(p.children);
  const dpi = p.imageResources?.resolutionInfo?.horizontalResolution;
  console.log(JSON.stringify({ width: p.width, height: p.height, dpi, layers: all.length, names: all.map((x) => x.name), texts: all.filter((x) => x.text).map((x) => x.text.text), fonts: [...new Set(all.filter((x) => x.text).map((x) => x.text.style?.font?.name).filter(Boolean))] }));
} else if (cmd === "make") {
  // file: { width, height, dpi, composite, layers: [{ name, png, left, top, text?: {...}, opacity }] } from bottom to top
  (async () => {
    const s = JSON.parse(fs.readFileSync(file, "utf8"));
    const canvas = async (png) => {
      const im = await loadImage(png);
      const c = createCanvas(im.width, im.height);
      c.getContext("2d").drawImage(im, 0, 0);
      return c;
    };
    const one = async (l) => {
      if (l.children) return { name: l.name, opened: true, children: await Promise.all(l.children.map(one)) };
      const c = await canvas(l.png);
      const t = l.text;
      return {
        name: l.name,
        left: l.left,
        top: l.top,
        right: l.left + c.width,
        bottom: l.top + c.height,
        opacity: l.opacity ?? 1,
        canvas: c,
        ...(t
          ? {
              text: {
                text: t.text,
                transform: [1, 0, 0, 1, t.x, t.y],
                antiAlias: "smooth",
                shapeType: "point",
                style: { font: { name: t.font }, fontSize: t.size, fillColor: t.color, tracking: t.tracking ?? 0, autoLeading: false, leading: t.leading, ...(t.rtl ? { characterDirection: 2 } : {}) },
                paragraphStyle: { justification: t.align },
              },
            }
          : {}),
      };
    };
    const psd = {
      width: s.width,
      height: s.height,
      children: await Promise.all(s.layers.map(one)),
      canvas: await canvas(s.composite),
      imageResources: { resolutionInfo: { horizontalResolution: s.dpi, horizontalResolutionUnit: "PPI", widthUnit: "Centimeters", verticalResolution: s.dpi, verticalResolutionUnit: "PPI", heightUnit: "Centimeters" } },
    };
    fs.writeFileSync(out, writePsdBuffer(psd, { generateThumbnail: true, noBackground: true }));
  })().catch((e) => {
    console.error(String(e?.stack ?? e).slice(0, 400));
    process.exit(1);
  });
}
