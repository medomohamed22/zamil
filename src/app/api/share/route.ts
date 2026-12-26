import { NextResponse, type NextRequest } from "next/server";
import { createShare, getShare, mediaStoreEnabled, sanitizeShare } from "@/lib/server/media";
import { clientIp, sharedLimit } from "@/lib/server/rateLimit";
import { authSession } from "@/lib/server/pi";

/**
 * POST /api/share — body { title, messages }. Stores a read-only snapshot
 * for 30 days and returns { id, url }. Only text and media already stored
 * on our Supabase are kept (no inline data, no keys).
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const limit = await sharedLimit("share", session.uid, 20, 3_600_000);
  if (!limit.ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  if (!mediaStoreEnabled()) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const declared = Number(req.headers.get("content-length"));
  if (declared > 400_000) return NextResponse.json({ error: "too_large" }, { status: 413 });
  let body: { title?: unknown; messages?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const messages = sanitizeShare(body.messages);
  if (messages.length === 0) return NextResponse.json({ error: "empty" }, { status: 400 });
  try {
    const title = typeof body.title === "string" ? body.title.slice(0, 120) : "";
    const { id, expiresAt } = await createShare(title, messages, req.signal);
    return NextResponse.json({ id, url: `${req.nextUrl.origin}/s/${id}`, expiresAt });
  } catch (err) {
    console.error(JSON.stringify({ event: "share_failed", error: err instanceof Error ? err.message.slice(0, 300) : String(err) }));
    return NextResponse.json({ error: "failed" }, { status: 502 });
  }
}

/** GET /api/share?id=… — a shared chat (public, like its /s/<id> page), for the Android app. */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!(await sharedLimit("share-get", clientIp(req.headers), 600, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  try {
    const chat = await getShare(id);
    if (!chat) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ chat }, { headers: { "Cache-Control": "public, max-age=300" } });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
