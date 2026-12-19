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
