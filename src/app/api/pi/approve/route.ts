import { NextResponse, type NextRequest } from "next/server";
import { sharedLimit } from "@/lib/server/rateLimit";
import { noteSecurity } from "@/lib/server/security";
import { piAppForHost, authSession } from "@/lib/server/pi";
import { approvePayment } from "@/lib/server/piPayments";

/** POST /api/pi/approve { paymentId } — called from onReadyForServerApproval. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!(await sharedLimit("approve", session.uid, 60, 3_600_000)).ok) {
    noteSecurity("rate_limited", req.headers, "pi/approve");
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { paymentId?: unknown };
  if (typeof body.paymentId !== "string" || !body.paymentId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const r = await approvePayment(piAppForHost(req.headers.get("host")), session, body.paymentId, req.signal);
    if (!r.ok && ["not_your_payment", "amount_mismatch", "bad_quote", "quote_used"].includes(r.error)) noteSecurity("payment_rejected", req.headers, `pi/approve ${r.error}`);
    return NextResponse.json(r, { status: r.ok ? 200 : 409 });
  } catch (err) {
    console.error("pi approve failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "upstream_error" }, { status: 502 });
  }
}
