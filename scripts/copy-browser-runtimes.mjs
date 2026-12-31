// Puts what runs in the user's browser into public/, served from our own site:
//   /pyodide/<version>/  Python (with numpy, pandas, openpyxl)
//   /studio/             video, GIF and 3D libraries of Zamil Studio (its own code is in public/studio)
// Wheels that aren't on npm are downloaded once at build time and checked
// against a fixed SHA-256. If a download fails the build goes on, and Zamil
// runs that code on the server instead.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const mod = (p) => path.join("node_modules", p);
const version = JSON.parse(readFileSync(mod("pyodide/package.json"), "utf8")).version;
const py = `public/pyodide/${version}`;
mkdirSync(py, { recursive: true });
for (const f of ["pyodide.js", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) copyFileSync(mod(`pyodide/${f}`), `${py}/${f}`);

const lock = JSON.parse(readFileSync(mod("pyodide/pyodide-lock.json"), "utf8")).packages;
const wheels = [
  ...["numpy", "pandas", "python-dateutil", "pytz", "six"].map((n) => ({ file: lock[n].file_name, sha: lock[n].sha256, url: `https://cdn.jsdelivr.net/pyodide/v${version}/full/${lock[n].file_name}` })),
  {
    file: "openpyxl-3.1.5-py2.py3-none-any.whl",
    sha: "5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2",
    url: "https://files.pythonhosted.org/packages/c0/da/977ded879c29cbd04de313843e76868e6e13408a94ed6b987245dc7c8506/openpyxl-3.1.5-py2.py3-none-any.whl",
  },
  {
    file: "et_xmlfile-2.0.0-py3-none-any.whl",
    sha: "7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa",
    url: "https://files.pythonhosted.org/packages/c1/8b/5fe2cc11fee489817272089c4203e679c63b570a5aaeb18d852ae3cbba6a/et_xmlfile-2.0.0-py3-none-any.whl",
  },
];
const sha = (b) => createHash("sha256").update(b).digest("hex");
await Promise.all(
  wheels.map(async (w) => {
    const to = `${py}/${w.file}`;
    if (existsSync(to) && sha(readFileSync(to)) === w.sha) return;
    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(w.url, { signal: AbortSignal.timeout(30_000) });
        const bytes = Buffer.from(await res.arrayBuffer());
        if (!res.ok || sha(bytes) !== w.sha) throw new Error(`status ${res.status} or wrong hash`);
        writeFileSync(to, bytes);
        return;
      } catch (e) {
        if (i === 2) console.warn(`browser Python: ${w.file} not available (${e.message})`);
      }
    }
  }),
);

// "Touch and edit": SlimSAM (Apache 2.0) finds the thing that was touched, on the user's own device.
mkdirSync("public/studio", { recursive: true });
const touch = "https://huggingface.co/Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx";
await Promise.all(
  [
    ["touch-see.onnx", "vision_encoder_quantized.onnx", "cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971"],
    ["touch-pick.onnx", "prompt_encoder_mask_decoder_quantized.onnx", "cb90b279f549d2cab7fd6e20c38522438c65d84bdcca3d2a764cff7d857fdce2"],
  ].map(async ([to, from, want]) => {
    const file = `public/studio/${to}`;
    if (existsSync(file) && sha(readFileSync(file)) === want) return;
    for (let i = 0; i < 3; i++) {
      try {
        const res = await fetch(`${touch}/${from}`, { signal: AbortSignal.timeout(60_000) });
        const bytes = Buffer.from(await res.arrayBuffer());
        if (!res.ok || sha(bytes) !== want) throw new Error(`status ${res.status} or wrong hash`);
        writeFileSync(file, bytes);
        return;
      } catch (e) {
        if (i === 2) console.warn(`touch and edit: ${to} not available (${e.message})`);
      }
    }
  }),
);

const fonts = "public/studio/fonts";
mkdirSync(fonts, { recursive: true });
for (const [from, to] of [
  ["mediabunny/dist/bundles/mediabunny.min.cjs", "mediabunny.js"],
  ["@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.js", "aac.js"],
  ["@mediabunny/mp3-encoder/dist/bundles/mediabunny-mp3-encoder.min.js", "mp3.js"],
  ["gifenc/dist/gifenc.js", "gifenc.js"],
  ["onnxruntime-web/dist/ort.wasm.min.js", "ort.js"],
  ["onnxruntime-web/dist/ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.mjs"],
  ["onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.wasm"],
  ["sts-rmbg-modnet/models/Xenova/modnet/onnx/model_quantized.onnx", "modnet.onnx"],
  ["three/build/three.module.js", "three.module.js"],
  ["three/build/three.core.js", "three.core.js"],
])
  copyFileSync(mod(from), `public/studio/${to}`);
for (const f of ["Cairo-Regular", "Cairo-Bold", "Cairo-ExtraBold", "Tajawal-Regular", "Tajawal-Bold", "Amiri-Regular"]) copyFileSync(`assets/fonts/${f}.ttf`, `${fonts}/${f}.ttf`);
copyFileSync(mod("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2"), `${fonts}/Inter.woff2`);
copyFileSync(mod("@fontsource-variable/playfair-display/files/playfair-display-latin-wght-normal.woff2"), `${fonts}/Playfair.woff2`);

console.log(`browser Python ${version} copied to public/`);
