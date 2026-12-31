// zamil-beta-media: files of the test edition (its own bucket and tables, see supabase/migrations/20270120_zamil_beta.sql).
// Auth: x-zamil-secret header, checked against Vault (zamil_beta_secret). verify_jwt = false.
// Actions (POST ?action=...): upload, cleanup, log_run, share_create, share_get.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "zamil-beta-media";
const TTL_SECONDS = 30 * 24 * 60 * 60;
// The project's 1 GB is shared with the Pi edition.
const QUOTA_BYTES = 350 * 1024 * 1024;
// Photoshop files are large.
const MAX_BYTES = 49 * 1024 * 1024;
const MAX_SHARE_BYTES = 300_000;
const MIME_EXT: Record<string, string> = {
  "image/webp": "webp",
  "image/png": "png",
  "image/jpeg": "jpg",
  "video/mp4": "mp4",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/csv": "csv",
  "text/plain": "txt",
  "text/markdown": "md",
  // From the workshop. Always a download, never shown as a page.
  "image/svg+xml": "svg",
  "application/zip": "zip",
  "application/octet-stream": "bin",
};
const IMAGES = new Set(["image/webp", "image/png", "image/jpeg"]);

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function db<T>(action: string, a: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc("zamil_beta_store", { p_action: action, a });
  if (error) throw new Error(`db ${action}: ${error.message}`);
  return data as T;
}

/** Expired files, then the oldest ones beyond this edition's space. */
async function cleanup(): Promise<number> {
  let gone = 0;
  for (let round = 0; round < 10; round++) {
    const rows = await db<{ id: string; path: string }[]>("media_old", { max: QUOTA_BYTES });
    if (!rows.length) break;
    const { error } = await supabase.storage.from(BUCKET).remove(rows.map((r) => r.path));
    if (error) throw new Error(`storage remove: ${error.message}`);
    await db("media_gone", { ids: rows.map((r) => r.id) });
    gone += rows.length;
  }
  return gone;
}

const int = (v: unknown, max = 2_000_000_000) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
const txt = (v: unknown, max = 80) => (typeof v === "string" ? v.slice(0, max) : null);

const run = (b: Record<string, unknown>) => ({
  model: txt(b.model) ?? "unknown",
  escalated: b.escalated === true,
  escalation_reason: txt(b.escalation_reason),
  steps: int(b.steps, 100),
  prompt_tokens: int(b.prompt_tokens),
  cached_tokens: int(b.cached_tokens),
  completion_tokens: int(b.completion_tokens),
  reasoning_tokens: int(b.reasoning_tokens),
  duration_ms: int(b.duration_ms, 1_000_000),
  tools: Array.isArray(b.tools) ? b.tools.filter((t) => typeof t === "string").slice(0, 40).map((t) => String(t).slice(0, 40)) : [],
  tool_errors: int(b.tool_errors, 100),
  images: int(b.images, 100),
  files: int(b.files, 100),
  error_code: txt(b.error_code, 40),
});

async function shareCreate(body: { title?: unknown; messages?: unknown }) {
  if (!Array.isArray(body.messages) || body.messages.length === 0) return json({ error: "bad_messages" }, 400);
  const payload = { messages: body.messages.slice(0, 200) };
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (bytes > MAX_SHARE_BYTES) return json({ error: "too_large" }, 413);
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const expires_at = new Date(Date.now() + TTL_SECONDS * 1000).toISOString();
  await db("share_put", { id, title: txt(body.title, 120) ?? "", payload, bytes, expires_at });
  return json({ id, expires_at });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = req.headers.get("x-zamil-secret") ?? "";
  try {
    if (secret.length < 32 || (await db<boolean>("secret_ok", { secret })) !== true) return json({ error: "unauthorized" }, 401);
    const url = new URL(req.url);
    const action = url.searchParams.get("action");
    if (action === "cleanup") {
      await db("share_old");
      return json({ deleted: await cleanup() });
    }
    if (action === "log_run") return json(await db("run_put", run(await req.json())));
    if (action === "share_create") return await shareCreate(await req.json());
    if (action === "share_get") {
      const id = url.searchParams.get("id") ?? "";
      const share = /^[A-Za-z0-9_-]{10,40}$/.test(id) ? await db<unknown>("share_get", { id }) : null;
      return share ? json(share) : json({ error: "not_found" }, 404);
    }
    if (action !== "upload") return json({ error: "unknown_action" }, 400);

    const id = req.headers.get("x-media-id") ?? "";
    const kind = req.headers.get("x-media-kind") ?? "";
    const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();
    if (!/^(img|video|file)_[a-z0-9]{6,40}$/.test(id)) return json({ error: "bad_id" }, 400);
    const ext = MIME_EXT[mime];
    const typeOk = kind === "image" ? IMAGES.has(mime) : kind === "video" ? mime === "video/mp4" : kind === "file" && !IMAGES.has(mime) && mime !== "video/mp4";
    if (!ext || !typeOk) return json({ error: "bad_type" }, 400);
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return json({ error: "bad_size" }, 413);
    const path = `${kind}s/${new Date().toISOString().slice(0, 7)}/${id}.${ext}`;
    const bucket = supabase.storage.from(BUCKET);
    const up = await bucket.upload(path, bytes, { contentType: mime, cacheControl: String(TTL_SECONDS), upsert: true });
    if (up.error) return json({ error: `upload: ${up.error.message}` }, 502);
    const expires_at = new Date(Date.now() + TTL_SECONDS * 1000).toISOString();
    try {
      await db("media_put", { id, kind, path, mime, bytes: bytes.length, original_bytes: Number(req.headers.get("x-original-bytes")) || null, expires_at });
    } catch (e) {
      await bucket.remove([path]);
      throw e;
    }
    const signed = await bucket.createSignedUrl(path, TTL_SECONDS);
    if (signed.error || !signed.data) return json({ error: `sign: ${signed.error?.message}` }, 502);
    await cleanup().catch(() => 0);
    return json({ url: signed.data.signedUrl, path, bytes: bytes.length, expires_at });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "failed" }, 500);
  }
});
