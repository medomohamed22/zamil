import { after, NextResponse, type NextRequest } from "next/server";
import { sharedLimit } from "@/lib/server/rateLimit";
import { aiConfig } from "@/lib/ai/config";
import { noteSecurity } from "@/lib/server/security";
import { track } from "@/lib/server/track";
import { catalog, itemName, newQuoteId, piAmount, piDb, piPriceUsd, authSession, type Item } from "@/lib/server/pi";

const QUOTE_TTL_SECONDS = 600;

/**
 * POST /api/pi/quote { item } — locks a price for 10 minutes: USD price ÷ live
 * PI-USDT (OKX), rounded up to 0.01 Pi. The client then calls Pi.createPayment
 * with exactly this amount and { quoteId } in metadata.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!(await sharedLimit("quote", session.uid, 40, 3_600_000)).ok) {
    noteSecurity("rate_limited", req.headers, "pi/quote");
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  let body: { item?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const item = catalog().find((c) => c.id === body.item);
  if (!item) return NextResponse.json({ error: "bad_item" }, { status: 400 });
  if ((await aiConfig()).off.payments) return NextResponse.json({ error: "payments_paused" }, { status: 503 });
  let price: number;
  try {
    price = (await piPriceUsd(req.signal)).price;
  } catch {
    return NextResponse.json({ error: "price_unavailable" }, { status: 503 });
  }
  const amount = piAmount(item.usd, price);
  const id = newQuoteId();
  try {
    const q = await piDb<{ id?: string; error?: string; expires_at?: string }>(
      "quote_create",
      { uid: session.uid, id, item: item.id as Item, usd: item.usd, price, amount, ttl: QUOTE_TTL_SECONDS },
      req.signal,
    );
    if (q.error) return NextResponse.json({ error: q.error }, { status: 409 });
    after(() => track(session.uid, ["pay_start"]));
    return NextResponse.json({
      quoteId: id,
      item: item.id,
      days: item.days,
      amount,
      expiresAt: q.expires_at,
      memo: `Zamil ${itemName(item.id)}`,
    });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
