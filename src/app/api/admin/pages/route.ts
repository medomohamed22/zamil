import { NextResponse, type NextRequest } from "next/server";
import { isAdminUsername } from "@/lib/admin";
import { agentDb, authSession } from "@/lib/server/pi";
import { isPageId } from "@/lib/server/pages";

/** POST /api/admin/pages {} → reported pages; { id, hidden } hides or restores one. Owner only. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!isAdminUsername(session.username)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; hidden?: unknown };
  try {
    if (isPageId(b.id)) await agentDb("space", { do: "page_hide", id: b.id, hidden: b.hidden === true });
    return NextResponse.json({ pages: await agentDb("space", { do: "reported" }) });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
