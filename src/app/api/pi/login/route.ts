import { isBeta } from "@/lib/edition";
import { after, NextResponse, type NextRequest } from "next/server";
import { piAppForHost, piDb, signSession, verifyPiAccessToken, type PiUser } from "@/lib/server/pi";
import { clientIp, sharedLimit } from "@/lib/server/rateLimit";
import { noteSecurity } from "@/lib/server/security";
import { track } from "@/lib/server/track";

/**
 * POST /api/pi/login { accessToken } — verifies the Pi access token with
 * /v2/me (Pi Browser authenticate or Pi Sign-in), creates the user, and
 * returns our session token (sent back as Authorization: Bearer ...).
 */
export async function POST(req: NextRequest) {
  if (isBeta()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const limit = await sharedLimit("pi-login", clientIp(req.headers), 300, 3_600_000);
  if (!limit.ok) {
    noteSecurity("rate_limited", req.headers, "pi/login");
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: { accessToken?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const token = typeof body.accessToken === "string" ? body.accessToken : "";
  const me = await verifyPiAccessToken(token, req.signal);
  if (!me) {
    noteSecurity("login_failed", req.headers, "pi/login");
    // Phones of one operator share an address, so only failures are limited tightly.
    const tries = await sharedLimit("pi-login-failed", clientIp(req.headers), 30, 3_600_000);
    return tries.ok ? NextResponse.json({ error: "invalid_token" }, { status: 401 }) : NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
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
    after(() => track(me.uid, ["login"]));
    return NextResponse.json({ token: session, user });
  } catch (err) {
    console.error("pi login failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "login_failed" }, { status: 502 });
  }
}
