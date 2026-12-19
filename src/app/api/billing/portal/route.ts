import { NextResponse, type NextRequest } from "next/server";
import { billingConfigured, customerPortal } from "@/lib/server/billing";
import { callerOf, userFromToken } from "@/lib/server/quota";
import { clientIp } from "@/lib/server/rateLimit";

/** POST /api/billing/portal — signed-in users only; returns { url } to manage or cancel the plan. */
export async function POST(req: NextRequest) {
  if (!billingConfigured()) return NextResponse.json({ error: "billing_unavailable" }, { status: 503 });
  const { token } = callerOf(req.headers, clientIp(req.headers));
  const user = token ? await userFromToken(token, req.signal) : null;
  if (!user) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  try {
    return NextResponse.json({ url: await customerPortal(user.id, req.signal) });
  } catch (err) {
    console.error("portal failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "portal_failed" }, { status: 502 });
  }
}
