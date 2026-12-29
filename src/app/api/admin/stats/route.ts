import { NextResponse, type NextRequest } from "next/server";
import { ownerOnly } from "@/lib/server/adminGate";
import { piDb } from "@/lib/server/pi";
import { noteSecurity } from "@/lib/server/security";

/** The totals look at every table, so a reload within this time reuses them. */
const KEEP_MS = 30_000;
let kept: { at: number; stats: unknown } | null = null;

/** POST /api/admin/stats: the owner's totals. Cost is what was really spent, from the ledger. Owner only. */
export async function POST(req: NextRequest) {
  const no = await ownerOnly(req.headers, "admin/stats");
  if (no) return no;
  // Every opening of the page is written down, so the owner would notice someone else's.
  noteSecurity("admin_open", req.headers, "admin");
  try {
    if (!kept || Date.now() - kept.at > KEEP_MS) kept = { at: Date.now(), stats: await piDb("admin_stats", {}, req.signal) };
    return NextResponse.json(kept.stats, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
