import { NextResponse, type NextRequest } from "next/server";
import { authSession, piDb } from "@/lib/server/pi";

/** POST /api/ai/stop { runId } — the app's Stop button: ends a reply the server is still running. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { runId?: unknown };
  const runId = typeof body.runId === "string" && /^[\w-]{8,64}$/.test(body.runId) ? body.runId : null;
  if (!runId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  await piDb("kv_put", { key: `stop:${runId}`, value: { uid: session.uid } }, req.signal).catch(() => {});
  return NextResponse.json({ ok: true });
}
