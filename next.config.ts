import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Skills are read from disk at runtime by the chat route.
  outputFileTracingIncludes: {
    // Skills and fonts are read from disk at runtime.
    "/api/ai/chat": ["./skills/**/*", "./assets/fonts/**/*"],
    "/api/health/render": ["./assets/fonts/**/*"],
  },
  // Vercel functions run on Linux x64 (glibc): sharp's musl and WebAssembly
  // builds are never used there, but would add ~27 MB to every function.
  outputFileTracingExcludes: {
    "*": [
      "./node_modules/@img/sharp-libvips-linuxmusl-*/**/*",
      "./node_modules/@img/sharp-linuxmusl-*/**/*",
      "./node_modules/@img/sharp-wasm32/**/*",
      "./node_modules/@img/sharp-*-arm64/**/*",
      "./node_modules/@img/sharp-*-arm/**/*",
    ],
  },
  serverExternalPackages: ["sharp"],
  // Safe headers only. No X-Frame-Options / frame-ancestors / COOP / COEP:
  // Pi Browser shows the app inside an iframe and opens SDK popups.
  async headers() {
    return [
      {
        // The Android app download: Android installs it as an app.
        source: "/downloads/:file*.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="zamil.apk"' },
          { key: "Cache-Control", value: "public, max-age=600" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // The microphone stays allowed (on-device voice typing).
          { key: "Permissions-Policy", value: "geolocation=(), usb=(), serial=(), bluetooth=(), hid=()" },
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
