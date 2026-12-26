import { NextResponse, type NextRequest } from "next/server";
import { ownerOnly } from "@/lib/server/adminGate";
import { dayCost, type DayStats } from "@/lib/admin";
import { piDb, piPriceUsd } from "@/lib/server/pi";

/**
 * POST /api/admin/stats — owner dashboard numbers. Only for the Pi usernames
 * in lib/admin (the session is signed by us after Pi verified the user).
 */
export async function POST(req: NextRequest) {
  const no = await ownerOnly(req.headers, "admin/stats");
  if (no) return no;
  try {
    const [stats, price] = await Promise.all([
      piDb<{ daily?: DayStats[] } & Record<string, unknown>>("admin_stats", {}, req.signal),
      piPriceUsd(req.signal).then((p) => p.price).catch(() => null),
    ]);
    const daily = (stats.daily ?? []).map((d) => ({ ...d, cost: dayCost(d) }));
    return NextResponse.json({ ...stats, daily, piUsd: price }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
