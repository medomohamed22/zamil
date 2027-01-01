// zamil-media: stores AI-generated images/videos/files for 30 days.
// Deployed to the Supabase project "Zamil" with verify_jwt = false.
// Auth: x-zamil-secret header, checked against Vault (zamil_media_secret).
// Actions (POST ?action=...):
//   upload  - raw body = file bytes; headers x-media-id, x-media-kind (image|video|file), x-original-bytes, content-type
//   cleanup - delete expired files + rows (called daily by pg_cron)
//   selftest - upload, sign, read back and delete a tiny file (health check)
//   log_run - insert one agent_runs metrics row (JSON body, metadata only)
//   share_create - store a read-only conversation snapshot (JSON {title, messages}) for 30 days
//   share_get - read one snapshot (?id=...)
//   quota_use - verify the user's access token (or use the hashed IP for guests) and count usage atomically
//   quota_status - today's usage for the same subject
//   billing_upsert - store a user's plan from a verified Polar webhook (JSON)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "zamil-media";
const TTL_SECONDS = 30 * 24 * 60 * 60;
// Free plan has 1 GB of file storage: the test edition has its own 350 MB. Keep this one under 450 MB by
// evicting the oldest files first.
const QUOTA_BYTES = 450 * 1024 * 1024;
// Photoshop files are large.
const MAX_BYTES = 49 * 1024 * 1024;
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
const IMAGE_MIMES = new Set(["image/webp", "image/png", "image/jpeg"]);

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function removeRows(rows: { id: string; path: string }[]) {
  if (rows.length === 0) return 0;
  const { error } = await supabase.storage.from(BUCKET).remove(rows.map((r) => r.path));
  if (error) throw new Error(`storage remove: ${error.message}`);
  const { error: dbErr } = await supabase.from("media").delete().in("id", rows.map((r) => r.id));
  if (dbErr) throw new Error(`db delete: ${dbErr.message}`);
  return rows.length;
}

async function enforceQuota() {
  const { data, error } = await supabase.from("media").select("id,path,bytes").order("created_at", { ascending: true });
  if (error || !data) return 0;
  let total = data.reduce((s, r) => s + (r.bytes as number), 0);
  const evict: { id: string; path: string }[] = [];
  for (const r of data) {
    if (total <= QUOTA_BYTES) break;
    evict.push({ id: r.id as string, path: r.path as string });
    total -= r.bytes as number;
  }
  return removeRows(evict);
}

async function cleanup() {
  let deleted = 0;
  for (let round = 0; round < 20; round++) {
    const { data, error } = await supabase
      .from("media")
      .select("id,path")
      .lt("expires_at", new Date().toISOString())
      .limit(500);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    deleted += await removeRows(data as { id: string; path: string }[]);
  }
  const { count: sharesDeleted } = await supabase
    .from("shares")
    .delete({ count: "exact" })
    .lt("expires_at", new Date().toISOString());
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10);
  await supabase.from("zamil_usage").delete().lt("day", weekAgo);
  return { deleted, evicted: await enforceQuota(), sharesDeleted: sharesDeleted ?? 0 };
}

// 1x1 WebP.
const TINY_WEBP = Uint8Array.from(atob("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=="), (c) => c.charCodeAt(0));

async function selftest() {
  const path = `images/selftest/img_selftest${Date.now()}.webp`;
  const up = await supabase.storage.from(BUCKET).upload(path, TINY_WEBP, { contentType: "image/webp", upsert: true });
  if (up.error) return { ok: false, step: "upload", error: up.error.message };
  const signed = await supabase.storage.from(BUCKET).createSignedUrl(path, 60);
  if (signed.error || !signed.data) return { ok: false, step: "sign", error: signed.error?.message };
  const res = await fetch(signed.data.signedUrl);
  const got = (await res.arrayBuffer()).byteLength;
  const db = await supabase.from("media").select("id", { count: "exact", head: true });
  await supabase.storage.from(BUCKET).remove([path]);
  return { ok: res.ok && got === TINY_WEBP.length && !db.error, readBack: got, dbCount: db.count ?? null, dbError: db.error?.message ?? null };
}

const int = (v: unknown, max = 2_000_000_000) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
const txt = (v: unknown, max = 80) => (typeof v === "string" ? v.slice(0, max) : null);

async function logRun(b: Record<string, unknown>) {
  const row = {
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
  };
  const { error } = await supabase.from("agent_runs").insert(row);
  return error ? { ok: false, error: error.message } : { ok: true };
}

const MAX_SHARE_BYTES = 300_000;

async function shareCreate(body: { title?: unknown; messages?: unknown }) {
  if (!Array.isArray(body.messages) || body.messages.length === 0) return json({ error: "bad_messages" }, 400);
  const payload = { messages: body.messages.slice(0, 200) };
  const raw = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(raw).length;
  if (bytes > MAX_SHARE_BYTES) return json({ error: "too_large" }, 413);
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  const title = typeof body.title === "string" ? body.title.slice(0, 120) : "";
  const expiresAt = new Date(Date.now() + TTL_SECONDS * 1000).toISOString();
  const { error } = await supabase.from("shares").insert({ id, title, payload, bytes, expires_at: expiresAt });
  if (error) return json({ error: `db: ${error.message}` }, 502);
  return json({ id, expires_at: expiresAt });
}

async function shareGet(id: string) {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(id)) return json({ error: "not_found" }, 404);
  const { data, error } = await supabase
    .from("shares")
    .select("title,payload,created_at,expires_at")
    .eq("id", id)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) return json({ error: error.message }, 502);
  if (!data) return json({ error: "not_found" }, 404);
  return json(data);
}

type Tier = "pro" | "user" | "guest";

async function hasActivePlan(userId: string): Promise<boolean> {
  const { data } = await supabase
    .from("zamil_subscriptions")
    .select("status,current_period_end")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return false;
  const live = data.status === "active" || data.status === "trialing";
  const end = data.current_period_end ? Date.parse(data.current_period_end as string) : 0;
  // Canceled plans stay paid until the end of the period they paid for.
  return live || (data.status === "canceled" && end > Date.now());
}

async function billingUpsert(b: Record<string, unknown>) {
  const userId = typeof b.user_id === "string" && /^[0-9a-f-]{36}$/.test(b.user_id) ? b.user_id : null;
  const status = typeof b.status === "string" ? b.status.slice(0, 30) : null;
  if (!userId || !status) return json({ error: "bad_request" }, 400);
  const row = {
    user_id: userId,
    status,
    subscription_id: typeof b.subscription_id === "string" ? b.subscription_id.slice(0, 80) : null,
    product_id: typeof b.product_id === "string" ? b.product_id.slice(0, 80) : null,
    current_period_end: typeof b.current_period_end === "string" ? b.current_period_end : null,
    cancel_at_period_end: b.cancel_at_period_end === true,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("zamil_subscriptions").upsert(row, { onConflict: "user_id" });
  if (error) return json({ error: error.message }, 502);
  return json({ ok: true });
}

const KINDS = new Set(["message", "image", "video", "code"]);

/** Signed-in (non-anonymous) user → "u:<id>"; otherwise the caller's hashed IP → "ip:<hash>". */
async function subjectOf(b: { token?: unknown; ip?: unknown }): Promise<{ subject: string; tier: Tier } | null> {
  if (typeof b.token === "string" && b.token.length > 20) {
    const { data } = await supabase.auth.getUser(b.token);
    const user = data?.user;
    if (user && !(user as { is_anonymous?: boolean }).is_anonymous) {
      return { subject: `u:${user.id}`, tier: (await hasActivePlan(user.id)) ? "pro" : "user" };
    }
  }
  if (typeof b.ip === "string" && /^[a-f0-9]{16,64}$/.test(b.ip)) return { subject: `ip:${b.ip}`, tier: "guest" };
  return null;
}

async function quotaUse(b: { token?: unknown; ip?: unknown; kind?: unknown; amount?: unknown; limits?: unknown }) {
  const who = await subjectOf(b);
  if (!who) return json({ error: "no_subject" }, 400);
  const kind = typeof b.kind === "string" && KINDS.has(b.kind) ? b.kind : null;
  if (!kind) return json({ error: "bad_kind" }, 400);
  const limits = (b.limits ?? {}) as Record<string, Record<string, number>>;
  const limit = Math.max(0, Math.min(10_000, Math.round(Number(limits[who.tier]?.[kind] ?? 0))));
  const amount = Math.max(0, Math.min(20, Math.round(Number(b.amount ?? 1))));
  const { data, error } = await supabase.rpc("zamil_quota_use", { p_subject: who.subject, p_kind: kind, p_amount: amount, p_limit: limit });
  if (error) return json({ error: error.message }, 502);
  return json({ ...(data as Record<string, unknown>), tier: who.tier });
}

async function quotaStatus(b: { token?: unknown; ip?: unknown }) {
  const who = await subjectOf(b);
  if (!who) return json({ error: "no_subject" }, 400);
  const { data, error } = await supabase.rpc("zamil_quota_status", { p_subject: who.subject });
  if (error) return json({ error: error.message }, 502);
  return json({ tier: who.tier, used: data ?? {} });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = req.headers.get("x-zamil-secret") ?? "";
  if (secret.length < 32) return json({ error: "unauthorized" }, 401);
  const { data: ok, error: authErr } = await supabase.rpc("zamil_media_secret_ok", { candidate: secret });
  if (authErr || ok !== true) return json({ error: "unauthorized" }, 401);

  const action = new URL(req.url).searchParams.get("action");
  try {
    if (action === "cleanup") return json(await cleanup());
    if (action === "selftest") return json(await selftest());
    if (action === "log_run") return json(await logRun(await req.json()));
    if (action === "share_create") return await shareCreate(await req.json());
    if (action === "quota_use") return await quotaUse(await req.json());
    if (action === "quota_status") return await quotaStatus(await req.json());
    if (action === "billing_upsert") return await billingUpsert(await req.json());
    if (action === "share_get") return await shareGet(new URL(req.url).searchParams.get("id") ?? "");
    if (action !== "upload") return json({ error: "unknown_action" }, 400);

    const id = req.headers.get("x-media-id") ?? "";
    const kind = req.headers.get("x-media-kind") ?? "";
    const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim();
    const originalBytes = Number(req.headers.get("x-original-bytes")) || null;
    if (!/^(img|video|file)_[a-z0-9]{6,40}$/.test(id)) return json({ error: "bad_id" }, 400);
    if (kind !== "image" && kind !== "video" && kind !== "file") return json({ error: "bad_kind" }, 400);
    const ext = MIME_EXT[mime];
    const typeOk =
      kind === "image" ? IMAGE_MIMES.has(mime) : kind === "video" ? mime === "video/mp4" : !!ext && !IMAGE_MIMES.has(mime) && mime !== "video/mp4";
    if (!ext || !typeOk) return json({ error: "bad_type" }, 400);
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return json({ error: "bad_size" }, 413);

    const month = new Date().toISOString().slice(0, 7);
    const path = `${kind}s/${month}/${id}.${ext}`;
    const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, bytes, {
      contentType: mime,
      cacheControl: String(TTL_SECONDS),
      upsert: true,
    });
    if (upErr) return json({ error: `upload: ${upErr.message}` }, 502);

    const expiresAt = new Date(Date.now() + TTL_SECONDS * 1000).toISOString();
    const { error: dbErr } = await supabase.from("media").upsert({
      id, kind, path, mime, bytes: bytes.length, original_bytes: originalBytes, expires_at: expiresAt,
    });
    if (dbErr) {
      await supabase.storage.from(BUCKET).remove([path]);
      return json({ error: `db: ${dbErr.message}` }, 502);
    }

    const { data: signed, error: signErr } = await supabase.storage.from(BUCKET).createSignedUrl(path, TTL_SECONDS);
    if (signErr || !signed) return json({ error: `sign: ${signErr?.message}` }, 502);

    // Keep total usage under the free-plan budget (oldest files go first).
    await enforceQuota().catch(() => 0);
    return json({ url: signed.signedUrl, path, bytes: bytes.length, expires_at: expiresAt });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "failed" }, 500);
  }
});
