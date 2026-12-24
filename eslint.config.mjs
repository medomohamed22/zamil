import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Copied from pdfjs-dist at build time.
    "public/pdf.worker.min.mjs",
    "public/pyodide/**",
    "public/ocr/**",
    "public/py/**",
    "public/studio/**",
    // The Windows app (Electron, CommonJS) has its own setup.
    "desktop/**",
    // The Android app (Expo) has its own setup.
    "mobile/**",
    // Supabase Edge Functions run on Deno, not Node.
    "supabase/**",
  ]),
]);

export default eslintConfig;
