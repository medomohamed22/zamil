/** Scenes and media edits of Zamil Studio, as they travel in a chat (made and shown on the user's device). */
export const STUDIO_MIME = "application/x-zamil-studio";

export interface MediaPart {
  file: string;
  from?: number;
  to?: number;
  speed?: number;
  volume?: number;
}
/** What the browser needs to draw it. */
export interface StudioJob {
  title: string;
  /** Scene: JavaScript with `config` and `draw(k)`. */
  code?: string;
  /** Media edit of the user's own files. */
  recipe?: { parts: MediaPart[]; output?: string; [k: string]: unknown };
  /** Pictures used, by image id. */
  images?: Record<string, string>;
}

/** Id of a scene or media edit (kept on the server for 30 days), or null for any other file. */
export function studioId(file: { mime: string; spec?: string }): string | null {
  return file.mime === STUDIO_MIME ? (/"id":"(scn_[0-9a-f]{12})"/.exec(file.spec ?? "")?.[1] ?? null) : null;
}

/** Names of the user's files a job reads. */
export function filesOf(job: StudioJob): string[] {
  if (job.recipe) return [...new Set(job.recipe.parts.map((p) => p.file))];
  return [...new Set([...(job.code ?? "").matchAll(/\bfile\s*:\s*(["'`])(.+?)\1/g)].map((m) => m[2]))];
}

export const isMedia = (a: { name: string; mime: string }) => /^(video|audio)\//.test(a.mime) || /\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(a.name);
