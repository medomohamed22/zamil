import { isBeta } from "@/lib/edition";
import { NextResponse, type NextRequest } from "next/server";
import { disconnectEverything } from "@/lib/server/connectors";
import { agentDb, authSession, forgetSessions, revokeSession } from "@/lib/server/pi";
import { sharedLimit } from "@/lib/server/rateLimit";
import { removeUploads } from "@/lib/server/uploads";

export const maxDuration = 60;

/**
 * POST /api/account/delete { confirm: "DELETE" } — the signed-in user's account and everything saved with it.
 * Connected apps are cut first (their access is kept outside our database); if that fails nothing is
 * deleted and the user can try again. Every sign-in of the account stops working.
 */
export async function POST(req: NextRequest) {
  // There the owner made the account, and removes it.
  if (isBeta()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { confirm?: unknown };
  if (b.confirm !== "DELETE") return NextResponse.json({ error: "not_confirmed" }, { status: 400 });
  if (!(await sharedLimit("account-delete", session.uid, 6, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  try {
    await disconnectEverything(session.uid);
  } catch (e) {
    console.error(JSON.stringify({ event: "account_apps_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    return NextResponse.json({ error: "apps_failed" }, { status: 502 });
  }
  try {
    const uploads = await agentDb<string[]>("account_uploads", { uid: session.uid });
    const r = await agentDb<{ ok?: boolean; error?: string }>("account_delete", { uid: session.uid });
    if (!r?.ok) return NextResponse.json({ error: r?.error ?? "failed" }, { status: 409 });
    forgetSessions();
    // Both are extras: the files are deleted within a day anyway, and old sign-ins are already refused.
    await Promise.allSettled([removeUploads(uploads ?? []), revokeSession({ ...session, uid: "deleted" })]);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(JSON.stringify({ event: "account_delete_failed", error: e instanceof Error ? e.message.slice(0, 200) : "" }));
    return NextResponse.json({ error: "failed" }, { status: 502 });
  }
}
