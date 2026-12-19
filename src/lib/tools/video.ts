/**
 * generate_video — short clips with muse-video-2.0 (async job: create, poll,
 * then the browser downloads the MP4 through /api/media/video).
 */

import { createVideo, getVideo, videoContent } from "@/lib/meta/client";
import { compressVideo, imageRefToDataUrl, mediaStoreEnabled, storeMedia } from "@/lib/server/media";
import { VIDEO_MODEL } from "@/lib/meta/models";
import { rateLimit } from "@/lib/server/rateLimit";
import type { ProducedVideo, Tool } from "@/lib/agent/types";

const RATIOS = {
  "16:9": { width: 1280, height: 720 },
  "9:16": { width: 720, height: 1280 },
  "1:1": { width: 960, height: 960 },
} as const;
type Ratio = keyof typeof RATIOS;

/** Seconds are billed: keep clips short unless the user asks. */
const DEFAULT_SECONDS = 5;
const MAX_SECONDS = 10;
const SERVER_KEY_VIDEOS_PER_DAY = 3;
const POLL_MS = 4_000;
const MAX_WAIT_MS = 240_000;

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

export const generateVideoTool: Tool = {
  name: "generate_video",
  description:
    "Create a short video clip (4–10 seconds) from a description, optionally animating images from this chat. " +
    "Call it only when the user explicitly asks for a video, clip, animation or reel — videos are slow and costly. " +
    "Write the prompt in ENGLISH: subject, action/motion, camera movement, setting, style, lighting. " +
    "Tell the user it takes about a minute.",
  parameters: {
    type: "object",
    properties: {
      prompt: { type: "string", description: "English video prompt with motion and camera." },
      ratio: { type: "string", enum: Object.keys(RATIOS), description: "16:9 (default), 9:16 for reels/stories, 1:1." },
      duration: { type: "integer", minimum: 4, maximum: MAX_SECONDS, description: `Seconds (default ${DEFAULT_SECONDS}).` },
      image_ids: {
        type: "array",
        items: { type: "string" },
        maxItems: 3,
        description: "Optional reference images to animate (upload_… or img_… ids).",
      },
    },
    required: ["prompt"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.prompt === "string" ? args.prompt : undefined),
  maxCallsPerTurn: 1,
  async run(args, ctx) {
    const prompt = typeof args.prompt === "string" ? args.prompt.trim() : "";
    if (!prompt) throw new Error("A prompt is required.");
    const ratio: Ratio = typeof args.ratio === "string" && args.ratio in RATIOS ? (args.ratio as Ratio) : "16:9";
    // On the shared key every video is exactly 8 seconds (one per Pro pass).
    const duration = ctx.serverKey
      ? 8
      : Math.min(MAX_SECONDS, Math.max(4, Number.isInteger(args.duration) ? (args.duration as number) : DEFAULT_SECONDS));
    const ids = Array.isArray(args.image_ids) ? args.image_ids.filter((x): x is string => typeof x === "string") : [];
    const refs = await Promise.all(
      ids.slice(0, 3).map((id) => {
        const url = ctx.imageRefs.get(id);
        if (!url) throw new Error(`Unknown image id "${id}". Known ids: ${[...ctx.imageRefs.keys()].join(", ") || "none"}.`);
        return imageRefToDataUrl(url, ctx.signal);
      }),
    );
    if (ctx.serverKey && ctx.consumeQuota) await ctx.consumeQuota("video");
    else if (ctx.serverKey) {
      const r = rateLimit(`video:${ctx.clientId}`, SERVER_KEY_VIDEOS_PER_DAY, 24 * 60 * 60 * 1000);
      if (!r.ok) throw new Error("Daily video limit reached on the shared key. Tell the user to add their own Meta API key in Settings.");
    }
    const auth = { apiKey: ctx.apiKey, baseURL: ctx.baseURL };
    const { width, height } = RATIOS[ratio];
    let job = await createVideo(auth, { model: VIDEO_MODEL, prompt, duration, ratio, referenceImages: refs, signal: ctx.signal });
    ctx.emit({ type: "video_pending", id: job.id, width, height, progress: 0 });
    const started = Date.now();
    while (job.status !== "completed") {
      if (job.status === "failed") throw new Error(job.error?.message || "The video model could not make this clip.");
      if (Date.now() - started > MAX_WAIT_MS) throw new Error("The video is taking too long. Try a shorter or simpler clip.");
      await sleep(POLL_MS, ctx.signal);
      job = await getVideo(auth, job.id, ctx.signal);
      ctx.emit({ type: "video_pending", id: job.id, width, height, progress: Math.max(0, Math.min(100, job.progress ?? 0)) });
    }
    const video: ProducedVideo = { id: job.id, width, height, seconds: Number(job.seconds) || duration, prompt };
    // Compress and keep it in Supabase for 30 days; the browser then plays
    // it straight from storage. Without storage it is fetched via /api/media/video.
    if (mediaStoreEnabled()) {
      try {
        const res = await videoContent(auth, job.id, ctx.signal);
        const original = Buffer.from(await res.arrayBuffer());
        const small = await compressVideo(original);
        const stored = await storeMedia({ id: job.id, kind: "video", mime: "video/mp4", bytes: small, originalBytes: original.length, signal: ctx.signal });
        video.url = stored.url;
      } catch {
        // Fall back to the proxy download.
      }
    }
    return {
      text: `Video ${job.id} (${video.seconds}s, ${ratio}) is ready and shown to the user. Reply with one short line.`,
      videos: [video],
    };
  },
};
