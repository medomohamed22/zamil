// zamil-upload: a short stop for files on their way to the AI.
// The phone or browser uploads straight to a private bucket with a one-time link; our server
// reads the file from there and removes it. Anything left behind goes after a few hours.
// Auth: x-zamil-secret header, checked against Vault (zamil_media_secret). verify_jwt = false.
// Actions (POST ?action=..., JSON { id }): sign, read, remove.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "zamil-uploads";
const LEFTOVER_MS = 6 * 60 * 60 * 1000;
/** Never more than this waiting at once (the project's storage is shared). */
const MAX_WAITING_BYTES = 400 * 1024 * 1024;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Remove what nobody came back for; returns the bytes still waiting. */
async function sweep(): Promise<number> {
  const { data } = await supabase.storage.from(BUCKET).list("", { limit: 1000, sortBy: { column: "created_at", order: "asc" } });
  const old = (data ?? []).filter((o) => o.created_at && Date.now() - Date.parse(o.created_at) > LEFTOVER_MS);
  if (old.length) await supabase.storage.from(BUCKET).remove(old.map((o) => o.name));
  return (data ?? []).filter((o) => !old.includes(o)).reduce((n, o) => n + (Number(o.metadata?.size) || 0), 0);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = req.headers.get("x-zamil-secret") ?? "";
  if (secret.length < 32) return json({ error: "unauthorized" }, 401);
  const { data: ok, error } = await supabase.rpc("zamil_media_secret_ok", { candidate: secret });
  if (error || ok !== true) return json({ error: "unauthorized" }, 401);
  const action = new URL(req.url).searchParams.get("action");
  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof id !== "string" || !/^up_[a-f0-9]{24}$/.test(id)) return json({ error: "bad_id" }, 400);
  const bucket = supabase.storage.from(BUCKET);
  if (action === "sign") {
    if ((await sweep()) > MAX_WAITING_BYTES) return json({ error: "busy" }, 503);
    const r = await bucket.createSignedUploadUrl(id);
    return r.data ? json({ url: r.data.signedUrl }) : json({ error: r.error?.message ?? "failed" }, 502);
  }
  if (action === "read") {
    const r = await bucket.createSignedUrl(id, 600);
    return r.data ? json({ url: r.data.signedUrl }) : json({ error: "not_found" }, 404);
  }
  if (action === "remove") {
    await bucket.remove([id]);
    return json({ ok: true });
  }
  return json({ error: "unknown_action" }, 400);
});
