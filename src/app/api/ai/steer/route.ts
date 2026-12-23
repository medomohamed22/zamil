import { NextResponse, type NextRequest } from "next/server";
import { agentDb, authSession } from "@/lib/server/pi";
import { rateLimit } from "@/lib/server/rateLimit";

/** POST /api/ai/steer { runId, text } — add something to a reply that is still running. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { runId?: unknown; text?: unknown };
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 4_000) : "";
  if (typeof b.runId !== "string" || !/^[\w-]{8,64}$/.test(b.runId) || !text) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (!rateLimit(`steer:${session.uid}`, 60, 3_600_000).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  // The key holds the user's own id, so nobody can speak into someone else's reply.
  await agentDb("steer_put", { uid: session.uid, id: b.runId, text });
  return NextResponse.json({ ok: true });
}
