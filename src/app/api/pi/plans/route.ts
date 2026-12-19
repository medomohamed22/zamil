import { NextResponse, type NextRequest } from "next/server";
import { catalog, piAmount, piPriceUsd, tierLimits, VIDEO_SECONDS } from "@/lib/server/pi";

/** POST /api/pi/plans — the catalog with Pi amounts at the live OKX price (display only; buying makes a fresh quote). */
export async function POST(req: NextRequest) {
  let price: number | null = null;
  try {
    price = (await piPriceUsd(req.signal)).price;
  } catch {
    price = null;
  }
  return NextResponse.json(
    {
      // Prices are shown in Pi only.
      items: catalog().map((c) => ({ id: c.id, days: c.days, pi: price ? piAmount(c.usd, price) : null })),
      limits: tierLimits(),
      videoSeconds: VIDEO_SECONDS,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
