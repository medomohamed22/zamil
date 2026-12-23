import { NextResponse, type NextRequest } from "next/server";
import { adminUsernames, isAdminUsername } from "@/lib/admin";
import { agentDb, authSession, tierLimits } from "@/lib/server/pi";

/** POST /api/admin/insights { days: 7|30, me? } — totals only, never a person. Owner only. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!isAdminUsername(session.username)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { days?: unknown; me?: unknown };
  try {
    const r = await agentDb("insights", { days: b.days === 7 ? 7 : 30, skip: b.me === true ? [] : adminUsernames(), free: tierLimits().free.message }, req.signal);
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
