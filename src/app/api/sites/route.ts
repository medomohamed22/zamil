import { NextResponse, type NextRequest } from "next/server";
import { isBeta } from "@/lib/edition";
import { authSession, siteDb } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";
import { addSite, decideSite, finishSite, listSites, refreshSite, removeSite, SignInAgain, startSite } from "@/lib/server/sites";
import { SITE_ID } from "@/lib/sites";

export const maxDuration = 300;

/** Our own codes; anything else is the site's fault and only goes to the log. */
const KNOWN = new Set(["not_found", "bad_key", "no_sign_in_page", "expired"]);

/**
 * POST /api/sites { op } — the signed-in person's own connections (test edition):
 *   list | add { url, name? } | start { id, key? } | finish { state, code, iss? } | refresh { id }
 *   ask { id, ask } | forget { id } (ask again for every tool) | remove { id }
 *   decide { id, approve, always? } — the answer to an approval card
 */
export async function POST(req: NextRequest) {
  if (!isBeta()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const { uid } = session;
  if (!(await sharedLimit("sites", uid, 240, 3_600_000, 4)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : "");
  const id = str(b.id, 40);
  const bad = () => NextResponse.json({ error: "bad_request" }, { status: 400 });
  const ok = (d: unknown) => NextResponse.json(d, { headers: { "Cache-Control": "no-store" } });
  if (["start", "refresh", "ask", "forget", "remove"].includes(String(b.op)) && !SITE_ID.test(id)) return bad();
  try {
    switch (b.op) {
      case "list":
        return ok({ sites: await listSites(uid, req.signal) });
      case "add": {
        const url = str(b.url, 2_000);
        if (!url) return bad();
        if (!(await sharedLimit("sites-add", uid, 20, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
        try {
          return ok({ site: await addSite(uid, { url, name: str(b.name, 60) }, req.signal) });
        } catch (e) {
          return NextResponse.json({ error: "bad_address", message: e instanceof Error ? e.message.slice(0, 300) : "" }, { status: 422 });
        }
      }
      case "start":
        return ok(await startSite(uid, id, str(b.key, 4_000)));
      case "finish": {
        const state = str(b.state, 200);
        const code = str(b.code, 4_000);
        if (!state || !code) return bad();
        return ok(await finishSite(uid, { state, code, iss: str(b.iss, 500) || undefined }));
      }
      case "refresh":
        return ok(await refreshSite(uid, id));
      case "ask":
        return ok(await siteDb("save", { uid, id, ask: b.ask !== false }));
      case "forget":
        return ok(await siteDb("save", { uid, id, forget: true }));
      case "remove":
        return ok({ ok: await removeSite(uid, id) });
      case "decide":
        return ok(await decideSite(uid, id, b.approve === true, b.always === true));
    }
    return bad();
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    const code = err instanceof SignInAgain ? (b.op === "start" ? "bad_key" : "sign_in") : KNOWN.has(message) ? message : "site_failed";
    // Never the site's full answer: it could carry something private.
    if (code === "site_failed") console.error(JSON.stringify({ event: "site_failed", op: String(b.op).slice(0, 12), kind: err instanceof Error ? err.name : "", message: message.replace(/https?:\/\/\S+/g, "[url]").slice(0, 200) }));
    return NextResponse.json({ error: code }, { status: code === "not_found" ? 404 : code === "site_failed" ? 502 : 409 });
  }
}
