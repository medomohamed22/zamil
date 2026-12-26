import { NextResponse, type NextRequest } from "next/server";
import { ownerOnly } from "@/lib/server/adminGate";
import { adminUsernames } from "@/lib/admin";
import { agentDb, tierLimits } from "@/lib/server/pi";

/** POST /api/admin/insights { days: 7|30, me? } — totals only, never a person. Owner only. */
export async function POST(req: NextRequest) {
  const no = await ownerOnly(req.headers, "admin/insights");
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { days?: unknown; me?: unknown };
  try {
    const r = await agentDb("insights", { days: b.days === 7 ? 7 : 30, skip: b.me === true ? [] : adminUsernames(), free: tierLimits().free.message }, req.signal);
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
