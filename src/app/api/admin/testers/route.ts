import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { claudeEnded, claudeEnds, claudeReady } from "@/lib/ai/config";
import { isBetaEffort, isBetaModel, LOGIN_RULE } from "@/lib/beta";
import { isBeta } from "@/lib/edition";
import { ownerOnly } from "@/lib/server/adminGate";
import { firstPassword, hashPassword } from "@/lib/server/beta";
import { disconnectEverything } from "@/lib/server/connectors";
import { betaDb } from "@/lib/server/pi";

const MOST = { account: 500, daily: 1_000, total: 10_000 };
/** Dollars from the page → micro-dollars, or null when it isn't a sensible amount. */
const money = (v: unknown, most: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= most ? Math.round(v * 1e6) : null);

/**
 * POST /api/admin/testers { op } — the owner's page of the test edition:
 * list, create, update, reset (new first password), remove, caps (whole site, a day and in all).
 * A password is shown once, in the answer that made it; only its hash is kept.
 */
export async function POST(req: NextRequest) {
  const refused = await ownerOnly(req.headers, "admin/testers");
  if (refused) return refused;
  if (!isBeta()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const bad = (error = "bad_request") => NextResponse.json({ error }, { status: 400 });
  const uid = typeof b.uid === "string" && /^[\w-]{6,40}$/.test(b.uid) ? b.uid : null;

  /** The fields create and update share; undefined = something in them is wrong. */
  const fields = () => {
    const out: Record<string, unknown> = {};
    if ("limit" in b && (out.limit = money(b.limit, MOST.account)) === null) return undefined;
    if ("models" in b) {
      if (!Array.isArray(b.models) || !b.models.length || !b.models.every(isBetaModel)) return undefined;
      out.models = [...new Set(b.models)];
    }
    if ("efforts" in b) {
      const e = b.efforts;
      if (!e || typeof e !== "object" || Array.isArray(e) || !Object.entries(e).every(([k, v]) => isBetaModel(k) && isBetaEffort(v))) return undefined;
      out.efforts = e;
    }
    if ("hide" in b) out.hide = b.hide === true;
    if ("disabled" in b) out.disabled = b.disabled === true;
    if ("note" in b) out.note = typeof b.note === "string" ? b.note.trim().slice(0, 200) : "";
    if ("expires_at" in b) {
      const at = typeof b.expires_at === "string" ? Date.parse(b.expires_at) : NaN;
      if (b.expires_at !== null && Number.isNaN(at)) return undefined;
      out.expires_at = b.expires_at === null ? null : new Date(at).toISOString();
    }
    return out;
  };

  try {
    switch (b.op) {
      case "list":
        return NextResponse.json(
          { ...(await betaDb<Record<string, unknown>>("accounts", {}, req.signal)), claude: claudeReady(), claudeEnds: claudeEnds(), claudeEnded: claudeEnded(), meta: Boolean(process.env.META_API_KEY?.trim()) },
          { headers: { "Cache-Control": "no-store" } },
        );
      case "create": {
        const login = typeof b.login === "string" ? b.login.trim().toLowerCase() : "";
        const f = fields();
        if (!LOGIN_RULE.test(login)) return bad("bad_name");
        if (!f || f.limit === undefined || !f.models) return bad();
        const password = firstPassword();
        const r = await betaDb<{ ok: boolean; error?: string }>("account_create", { ...f, uid: `b_${randomBytes(9).toString("hex")}`, login, hash: await hashPassword(password) });
        return r.ok ? NextResponse.json({ ok: true, login, password }, { headers: { "Cache-Control": "no-store" } }) : NextResponse.json({ error: r.error ?? "failed" }, { status: 409 });
      }
      case "update": {
        const f = fields();
        if (!uid || !f || !Object.keys(f).length) return bad();
        const r = await betaDb<{ ok: boolean }>("account_update", { ...f, uid });
        return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      case "reset": {
        if (!uid) return bad();
        const password = firstPassword();
        const r = await betaDb<{ ok: boolean }>("account_reset", { uid, hash: await hashPassword(password) });
        return r.ok ? NextResponse.json({ ok: true, password }, { headers: { "Cache-Control": "no-store" } }) : NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      case "remove": {
        if (!uid) return bad();
        // Their connected apps are kept outside our database: cut first.
        await disconnectEverything(uid);
        const r = await betaDb<{ ok: boolean }>("account_remove", { uid });
        return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      case "caps": {
        const daily = money(b.daily, MOST.daily);
        const total = money(b.total, MOST.total);
        if (daily === null || total === null) return bad();
        return NextResponse.json(await betaDb("caps", { daily, total }));
      }
    }
    return bad();
  } catch (err) {
    console.error(JSON.stringify({ event: "testers_failed", op: String(b.op).slice(0, 20), error: err instanceof Error ? err.message.slice(0, 200) : "" }));
    return NextResponse.json({ error: "failed" }, { status: 502 });
  }
}
