import { NextResponse, type NextRequest } from "next/server";
import { dayCost, isAdminUsername, type DayStats } from "@/lib/admin";
import { piDb, piPriceUsd, sessionFromHeaders } from "@/lib/server/pi";

/**
 * POST /api/admin/stats — owner dashboard numbers. Only for the Pi usernames
 * in lib/admin (the session is signed by us after Pi verified the user).
 */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!isAdminUsername(session.username)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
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
