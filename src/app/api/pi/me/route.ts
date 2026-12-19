import { NextResponse, type NextRequest } from "next/server";
import { catalog, FREE_TRIAL, piDb, sessionFromHeaders, tierLimits, VIDEO_SECONDS, type PiUser } from "@/lib/server/pi";

/** POST /api/pi/me — the signed-in user's plan, today's usage, limits and recent payments. */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  try {
    const [status, payments] = await Promise.all([
      piDb<{ user: PiUser; used: Record<string, number> } | null>("quota_status", { uid: session.uid }, req.signal),
      piDb<unknown[]>("payments_list", { uid: session.uid }, req.signal),
    ]);
    if (!status) return NextResponse.json({ error: "auth_required" }, { status: 401 });
    const limits = tierLimits();
    return NextResponse.json(
      { user: status.user, used: status.used ?? {}, limits: limits[status.user.tier], allLimits: limits, catalog: catalog().map((c) => ({ id: c.id, days: c.days })), videoSeconds: VIDEO_SECONDS, trialInputChars: FREE_TRIAL.inputChars, payments },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
