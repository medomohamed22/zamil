import { NextResponse, type NextRequest } from "next/server";
import { piDb, sessionFromHeaders } from "@/lib/server/pi";

/** POST /api/pi/cancel { paymentId } — from onCancel: frees the quote. */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { paymentId?: unknown };
  if (typeof body.paymentId !== "string") return NextResponse.json({ error: "bad_request" }, { status: 400 });
  await piDb("payment_cancel", { uid: session.uid, payment_id: body.paymentId }, req.signal).catch(() => {});
  return NextResponse.json({ ok: true });
}
