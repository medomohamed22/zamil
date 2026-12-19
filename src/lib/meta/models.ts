/**
 * Meta Muse model ids used by Zamil. These are the ids GET /v1/models
 * returns — `muse-ember` alone (no version) does NOT exist and is rejected
 * with model_not_found, so it is mapped to the current chat model.
 */

/** Default chat + tool-calling model (cheap, fast, good at tool calls). */
export const DEFAULT_CHAT_MODEL = "muse-ember-1.1";
/** Image generation and editing. */
export const IMAGE_MODEL = "muse-image-2.0";
/** Video generation (async). */
export const VIDEO_MODEL = "muse-video-2.0";
/** Speech-to-text. */
export const TRANSCRIBE_MODEL = "muse-voice-transcribe-1.0";

/** Ids saved by older versions of Zamil that the API no longer accepts. */
const LEGACY_IDS: Record<string, string> = {
  "muse-ember": DEFAULT_CHAT_MODEL,
};

/** Resolve the chat model: explicit choice > env > default, with legacy ids fixed. */
export function resolveChatModel(...candidates: (string | undefined | null)[]): string {
  for (const c of candidates) {
    const id = typeof c === "string" ? c.trim() : "";
    if (id) return LEGACY_IDS[id] ?? id;
  }
  return DEFAULT_CHAT_MODEL;
}

/** True for text/chat models (the ones the Settings picker should offer).
 * GET /v1/models also lists image, video, voice and segmentation models. */
export function isChatModel(id: string): boolean {
  return /^muse-(ember|spark|wonder)\b/.test(id);
}
