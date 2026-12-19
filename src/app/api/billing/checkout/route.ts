import { NextResponse, type NextRequest } from "next/server";
import { billingConfigured, createCheckout } from "@/lib/server/billing";
import { callerOf, userFromToken } from "@/lib/server/quota";
import { clientIp } from "@/lib/server/rateLimit";

/** POST /api/billing/checkout — signed-in users only; returns { url } of Polar's hosted checkout. */
export async function POST(req: NextRequest) {
  if (!billingConfigured()) return NextResponse.json({ error: "billing_unavailable" }, { status: 503 });
  const { token } = callerOf(req.headers, clientIp(req.headers));
  const user = token ? await userFromToken(token, req.signal) : null;
  if (!user) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  try {
    const url = await createCheckout(user, req.nextUrl.origin, req.signal);
    return NextResponse.json({ url });
  } catch (err) {
    console.error("checkout failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "checkout_failed" }, { status: 502 });
  }
}
