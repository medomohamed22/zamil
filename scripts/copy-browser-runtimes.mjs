// Puts what runs in the user's browser into public/, served from our own site:
//   /pyodide/<version>/  Python (with numpy, pandas, openpyxl)
//   /ocr/                text recognition (Arabic + English)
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

mkdirSync("public/ocr", { recursive: true });
copyFileSync(mod("tesseract.js/dist/worker.min.js"), "public/ocr/worker.min.js");
for (const f of ["tesseract-core-lstm", "tesseract-core-simd-lstm", "tesseract-core-relaxedsimd-lstm"]) copyFileSync(mod(`tesseract.js-core/${f}.wasm.js`), `public/ocr/${f}.wasm.js`);
for (const l of ["ara", "eng"]) copyFileSync(mod(`@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`), `public/ocr/${l}.traineddata.gz`);
console.log(`browser Python ${version} and OCR copied to public/`);
