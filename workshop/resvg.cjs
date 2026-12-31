// Draws svgs as pictures with exact fonts: { fonts: [files], jobs: [{ svg, width, out }] }
const fs = require("fs");
const from = (process.env.ZAMIL_NODE || "/opt/zamil/node_modules").replace(/\/node_modules$/, "");
const { Resvg } = require(require.resolve("@resvg/resvg-js", { paths: [from] }));
const q = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const j of q.jobs) {
  const r = new Resvg(j.svg, { fitTo: { mode: "width", value: j.width }, font: { loadSystemFonts: false, fontFiles: q.fonts }, shapeRendering: 2, textRendering: 2 });
  fs.writeFileSync(j.out, r.render().asPng());
}
