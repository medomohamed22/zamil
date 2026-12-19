import { NextResponse, type NextRequest } from "next/server";
import { piAppForHost, sessionFromHeaders } from "@/lib/server/pi";
import { completePayment } from "@/lib/server/piPayments";

/** POST /api/pi/complete { paymentId, txid } — called from onReadyForServerCompletion. */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { paymentId?: unknown; txid?: unknown };
  if (typeof body.paymentId !== "string" || !body.paymentId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const r = await completePayment(
      piAppForHost(req.headers.get("host")),
      session,
      body.paymentId,
      typeof body.txid === "string" ? body.txid : "",
      req.signal,
    );
    return NextResponse.json(r, { status: r.ok ? 200 : 409 });
  } catch (err) {
    console.error("pi complete failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "upstream_error" }, { status: 502 });
  }
}
