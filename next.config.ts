import type { NextConfig } from "next";

const SUPABASE = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
/**
 * What our own pages may load. Watching only for now: browsers report what it would block to
 * /api/csp-report (shown in /admin), and it is enforced once it is clean inside Pi Browser.
 * 'unsafe-inline' is needed by the pages Next.js builds ahead of time.
 */
const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://sdk.minepi.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `media-src 'self' data: blob: ${SUPABASE}`,
  `connect-src 'self' data: blob: ${SUPABASE} https://*.minepi.com`,
  "worker-src 'self' blob:",
  "frame-src 'self' data: blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "report-uri /api/csp-report",
].join("; ");

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Skills are read from disk at runtime by the chat route.
  outputFileTracingIncludes: {
    // Skills and fonts are read from disk at runtime.
    "/api/ai/chat": ["./skills/**/*", "./assets/fonts/**/*", "./workshop/*"],
    "/api/tasks": ["./skills/**/*", "./assets/fonts/**/*", "./workshop/*"],
    "/api/tasks/tick": ["./skills/**/*", "./assets/fonts/**/*", "./workshop/*"],
  },
  // Vercel functions run on Linux x64 (glibc): sharp's musl and WebAssembly
  // builds are never used there, but would add ~27 MB to every function.
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/@img/sharp-libvips-linuxmusl-*/**/*",
      "./node_modules/@img/sharp-linuxmusl-*/**/*",
      "./node_modules/@img/sharp-wasm32/**/*",
      "./node_modules/@napi-rs/canvas-linux-x64-musl/**/*",
      "./node_modules/@img/sharp-*-arm64/**/*",
      "./node_modules/@img/sharp-*-arm/**/*",
    ],
  },
  serverExternalPackages: ["sharp", "@napi-rs/canvas", "@vercel/sandbox"],
  // The app is no longer offered for download.
  async redirects() {
    return [{ source: "/app", destination: "/", permanent: false }];
  },
  // Safe headers only. No X-Frame-Options / frame-ancestors / COOP / COEP:
  // Pi Browser shows the app inside an iframe and opens SDK popups.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // The microphone stays allowed (on-device voice typing).
          { key: "Permissions-Policy", value: "geolocation=(self), usb=(), serial=(), bluetooth=(), hid=()" },
        ],
      },
      // Enforced already: no plug-ins, and nothing can change where the page's addresses point.
      { source: "/((?!api/|_next/|pyodide/|studio/|py/|p/).*)", headers: [{ key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'" }, { key: "Content-Security-Policy-Report-Only", value: PAGE_POLICY }] },
      // Published pages run in a frame that may never lead anywhere else (see lib/lockedPage).
      { source: "/p/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-src 'self'; object-src 'none'; base-uri 'self'" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      // Python runs in a frame with no origin of its own: it can load these files and nothing else.
      {
        source: "/pyodide/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      // Zamil Studio: the same kind of frame, for scenes, video and sound made on the device.
      { source: "/studio/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      {
        source: "/studio/runner.html",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "sandbox allow-scripts; default-src 'none'; script-src 'self' blob: 'unsafe-eval' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob: data:; media-src blob:",
          },
        ],
      },
      {
        source: "/py/runner.html",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "sandbox allow-scripts; default-src 'none'; script-src 'self' blob: 'unsafe-eval' 'wasm-unsafe-eval'; worker-src blob:; connect-src 'self'",
          },
        ],
      },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    // The in-browser TTS (Piper/emscripten) has a Node-only branch that requires fs/path.
    resolveAlias: {
      fs: { browser: "./src/lib/empty-module.ts" },
      path: { browser: "./src/lib/empty-module.ts" },
      // unzipper (inside exceljs) can read from Amazon S3; we never do, and the package isn't installed.
      "@aws-sdk/client-s3": "./src/lib/empty-module.ts",
    },
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
