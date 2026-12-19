import { NextResponse, type NextRequest } from "next/server";
import { appStates, connectApp, connectorsEnabled, CONNECTOR_TOOLKITS, disconnectApp, userSession } from "@/lib/server/connectors";
import { sessionFromHeaders } from "@/lib/server/pi";
import { rateLimit } from "@/lib/server/rateLimit";

/**
 * POST /api/connectors { op: "list" | "connect" | "disconnect", toolkit? }
 *   list       → { enabled, apps: [{ slug, name, logo, connected }] }
 *   connect    → { url }  (Composio Connect Link; open it, sign in, come back)
 *   disconnect → { ok }
 */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!connectorsEnabled()) return NextResponse.json({ enabled: false, apps: [] });
  if (!rateLimit(`connectors:${session.uid}`, 60, 60 * 60 * 1000).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { op?: string; toolkit?: string };
  const host = req.headers.get("host") ?? "zamil-two.vercel.app";
  const callbackUrl = `https://${host}/connected`;
  try {
    const s = await userSession(session.uid, callbackUrl);
    if (body.op === "connect" && typeof body.toolkit === "string" && CONNECTOR_TOOLKITS.includes(body.toolkit)) {
      return NextResponse.json({ url: await connectApp(s, body.toolkit, callbackUrl) });
    }
    if (body.op === "disconnect" && typeof body.toolkit === "string" && CONNECTOR_TOOLKITS.includes(body.toolkit)) {
      return NextResponse.json({ ok: await disconnectApp(s, body.toolkit) });
    }
    return NextResponse.json({ enabled: true, apps: await appStates(s) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error(JSON.stringify({ event: "connectors_error", op: body.op, message: err instanceof Error ? err.message : String(err) }));
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
