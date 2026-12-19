// Copies pdf.js's worker into public/ so the PDF preview can load it from
// our own origin (same version as the installed pdfjs-dist).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const src = path.join(path.dirname(require.resolve("pdfjs-dist/package.json")), "legacy/build/pdf.worker.min.mjs");
mkdirSync("public", { recursive: true });
copyFileSync(src, "public/pdf.worker.min.mjs");
console.log("pdf.js worker copied to public/pdf.worker.min.mjs");
