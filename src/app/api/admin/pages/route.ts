import { NextResponse, type NextRequest } from "next/server";
import { ownerOnly } from "@/lib/server/adminGate";
import { agentDb } from "@/lib/server/pi";
import { isPageId } from "@/lib/server/pages";

/** POST /api/admin/pages {} → reported pages; { id, hidden } hides or restores one. Owner only. */
export async function POST(req: NextRequest) {
  const no = await ownerOnly(req.headers, "admin/pages");
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; hidden?: unknown };
  try {
    if (isPageId(b.id)) await agentDb("space", { do: "page_hide", id: b.id, hidden: b.hidden === true });
    return NextResponse.json({ pages: await agentDb("space", { do: "reported" }) });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
