// zamil-upload: a short stop for files on their way to the AI.
// The phone or browser uploads straight to a private bucket with a one-time link; our server
// reads the file from there. Files that can be edited stay for a day; the oldest go first if space runs short.
// Auth: x-zamil-secret header, checked against Vault (zamil_media_secret). verify_jwt = false.
// Actions (POST ?action=..., JSON { id }): sign, read, remove; sweep (daily, no id).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "zamil-uploads";
const KEEP_MS = 24 * 60 * 60 * 1000;
/** Never more than this at once (the project's storage is shared). */
const MAX_BYTES = 400 * 1024 * 1024;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Remove what is over a day old, then the oldest until the rest fits. */
async function sweep(): Promise<void> {
  const { data } = await supabase.storage.from(BUCKET).list("", { limit: 1000, sortBy: { column: "created_at", order: "asc" } });
  const all = (data ?? []).map((o) => ({ name: o.name, at: Date.parse(o.created_at ?? ""), size: Number(o.metadata?.size) || 0 }));
  let total = all.reduce((n, o) => n + o.size, 0);
  const gone: string[] = [];
  for (const o of all) {
    if (Date.now() - o.at < KEEP_MS && total <= MAX_BYTES) break;
    gone.push(o.name);
    total -= o.size;
  }
  if (gone.length) await supabase.storage.from(BUCKET).remove(gone);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const secret = req.headers.get("x-zamil-secret") ?? "";
  if (secret.length < 32) return json({ error: "unauthorized" }, 401);
  const { data: ok, error } = await supabase.rpc("zamil_media_secret_ok", { candidate: secret });
  if (error || ok !== true) return json({ error: "unauthorized" }, 401);
  const action = new URL(req.url).searchParams.get("action");
  if (action === "sweep") {
    await sweep();
    return json({ ok: true });
  }
  const { id } = (await req.json().catch(() => ({}))) as { id?: unknown };
  if (typeof id !== "string" || !/^up_[a-f0-9]{24}$/.test(id)) return json({ error: "bad_id" }, 400);
  const bucket = supabase.storage.from(BUCKET);
  if (action === "sign") {
    await sweep().catch(() => undefined);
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
