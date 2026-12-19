import { NextResponse, type NextRequest } from "next/server";
import { piAppForHost, piDb, piPaymentsApi, sessionFromHeaders, type PiPayment } from "@/lib/server/pi";
import { completePayment } from "@/lib/server/piPayments";

/**
 * POST /api/pi/incomplete { paymentId } — from onIncompletePaymentFound.
 * If the user already paid on-chain, finish it (and grant the pass);
 * otherwise cancel it so a new payment can start.
 */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { paymentId?: unknown };
  if (typeof body.paymentId !== "string" || !body.paymentId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const app = piAppForHost(req.headers.get("host"));
  try {
    const payment = await piPaymentsApi<PiPayment>(app, `/payments/${encodeURIComponent(body.paymentId)}`, {}, req.signal);
    if (payment.user_uid !== session.uid) return NextResponse.json({ ok: false, error: "not_your_payment" }, { status: 403 });
    if (payment.transaction?.txid) {
      const r = await completePayment(app, session, body.paymentId, payment.transaction.txid, req.signal);
      return NextResponse.json({ ...r, resolved: "completed" });
    }
    await piPaymentsApi(app, `/payments/${encodeURIComponent(body.paymentId)}/cancel`, { method: "POST" }, req.signal).catch(() => {});
    await piDb("payment_cancel", { uid: session.uid, payment_id: body.paymentId }, req.signal).catch(() => {});
    return NextResponse.json({ ok: true, resolved: "cancelled" });
  } catch (err) {
    console.error("pi incomplete failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "upstream_error" }, { status: 502 });
  }
}
