import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Skills are read from disk at runtime by the chat route.
  outputFileTracingIncludes: {
    // Skills are read at runtime; ffmpeg compresses generated videos.
    "/api/ai/chat": ["./skills/**/*", "./assets/fonts/**/*", "./node_modules/ffmpeg-static/ffmpeg"],
    "/api/health/render": ["./assets/fonts/**/*"],
  },
  serverExternalPackages: ["sharp", "ffmpeg-static"],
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
