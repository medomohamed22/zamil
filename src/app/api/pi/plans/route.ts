import { NextResponse, type NextRequest } from "next/server";
import { catalog, piAmount, piPriceUsd, tierLimits, VIDEO_SECONDS } from "@/lib/server/pi";

/**
 * GET /api/pi/plans — the catalog with Pi amounts at the live OKX price
 * (display only; buying makes a fresh quote). The same for everyone, so the
 * CDN serves it for a minute and most visits never run this function.
 */
export async function GET(req: NextRequest) {
  let price: number | null = null;
  try {
    price = (await piPriceUsd(req.signal)).price;
  } catch {
    price = null;
  }
  return NextResponse.json(
    {
      // Prices are shown in Pi only.
      items: catalog().map((c) => ({ id: c.id, days: c.days, ...(c.messages ? { messages: c.messages } : {}), pi: price ? piAmount(c.usd, price) : null })),
      limits: tierLimits(),
      videoSeconds: VIDEO_SECONDS,
    },
    {
      headers: {
        "Cache-Control": price ? "public, max-age=0, s-maxage=60, stale-while-revalidate=120" : "public, max-age=0, s-maxage=10",
      },
    },
  );
}

/** Older clients used POST. */
export const POST = GET;
