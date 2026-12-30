import { siteHost } from "@/lib/edition";
import { NextResponse, type NextRequest } from "next/server";
import { appStates, connectApp, connectorsEnabled, CONNECTOR_TOOLKITS, decideApproval, disconnectApp, userSession } from "@/lib/server/connectors";
import { isAdmin } from "@/lib/admin";
import { appLimitsFor, piDb, authSession, type Tier } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";

/**
 * POST /api/connectors { op: "list" | "connect" | "disconnect", toolkit? }
 *   list       → { enabled, locked, limit, apps: [{ slug, name, logo, connected }] }
 * Paid plans only: on the free plan, list answers { locked: true } and the
 * other ops are refused (no Composio session is created).
 *   connect    → { url }  (Composio Connect Link; open it, sign in, come back)
 *   disconnect → { ok }
 *   approval { id, decision: "approve" | "deny" } → { status, result? }
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!connectorsEnabled()) return NextResponse.json({ enabled: false, apps: [] });
  if (!(await sharedLimit("connectors", session.uid, 60, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { op?: string; toolkit?: string; id?: string; decision?: string };
  const user = await piDb<{ tier?: Tier } | null>("user_get", { uid: session.uid }, req.signal).catch(() => null);
  const tier: Tier = user?.tier ?? "free";
  const limit = appLimitsFor(session.username, () => isAdmin(session))[tier].app;
  if (limit <= 0) {
    return body.op === "connect" || body.op === "disconnect"
      ? NextResponse.json({ error: "plan_required" }, { status: 403 })
      : NextResponse.json({ enabled: true, locked: true, limit: 0, apps: [] });
  }
  const host = req.headers.get("host") ?? siteHost();
  const callbackUrl = `https://${host}/connected`;
  try {
    if (body.op === "approval" && typeof body.id === "string") {
      return NextResponse.json(await decideApproval(session.uid, body.id, body.decision === "approve", callbackUrl));
    }
    const s = await userSession(session.uid, callbackUrl);
    if (body.op === "connect" && typeof body.toolkit === "string" && CONNECTOR_TOOLKITS.includes(body.toolkit)) {
      return NextResponse.json({ url: await connectApp(s, body.toolkit, callbackUrl) });
    }
    if (body.op === "disconnect" && typeof body.toolkit === "string" && CONNECTOR_TOOLKITS.includes(body.toolkit)) {
      return NextResponse.json({ ok: await disconnectApp(s, body.toolkit) });
    }
    return NextResponse.json({ enabled: true, locked: false, limit, apps: await appStates(s) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(JSON.stringify({ event: "connectors_error", op: body.op, message: err instanceof Error ? err.message : String(err) }));
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
