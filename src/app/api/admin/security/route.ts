import { NextResponse, type NextRequest } from "next/server";
import { ownerOnly } from "@/lib/server/adminGate";
import { agentDb } from "@/lib/server/pi";

/** POST /api/admin/security → refused attempts and alerts of the last 7 days (numbers only). Owner only. */
export async function POST(req: NextRequest) {
  const no = await ownerOnly(req.headers, "admin/security");
  if (no) return no;
  try {
    return NextResponse.json(await agentDb("guard_report", {}, req.signal), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
