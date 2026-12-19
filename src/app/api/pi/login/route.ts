import { NextResponse, type NextRequest } from "next/server";
import { piAppForHost, piDb, signSession, verifyPiAccessToken, type PiUser } from "@/lib/server/pi";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";

/**
 * POST /api/pi/login { accessToken } — verifies the Pi access token with
 * /v2/me (Pi Browser authenticate or Pi Sign-in), creates the user, and
 * returns our session token (sent back as Authorization: Bearer ...).
 */
export async function POST(req: NextRequest) {
  const limit = rateLimit(`pi-login:${clientIp(req.headers)}`, 30, 60 * 60 * 1000);
  if (!limit.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  let body: { accessToken?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const token = typeof body.accessToken === "string" ? body.accessToken : "";
  const me = await verifyPiAccessToken(token, req.signal);
  if (!me) return NextResponse.json({ error: "invalid_token" }, { status: 401 });
  const app = piAppForHost(req.headers.get("host"));
  try {
    const user = await piDb<PiUser>(
      "user_upsert",
      {
        uid: me.uid,
        username: me.username ?? null,
        network: app.network,
        notify: me.scopes.includes("in_app_notifications"),
      },
      req.signal,
    );
    const session = signSession({ uid: me.uid, username: me.username ?? "", net: app.network });
    return NextResponse.json({ token: session, user });
  } catch (err) {
    console.error("pi login failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "login_failed" }, { status: 502 });
  }
}
