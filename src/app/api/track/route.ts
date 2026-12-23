import { NextResponse, type NextRequest } from "next/server";
import { CLIENT_EVENTS } from "@/lib/events";
import { authSession } from "@/lib/server/pi";
import { rateLimit } from "@/lib/server/rateLimit";
import { track } from "@/lib/server/track";

/** POST /api/track { events } — which screens and buttons are used (names from a fixed list only). */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!rateLimit(`track:${session.uid}`, 120, 3_600_000).ok) return NextResponse.json({ ok: true });
  const b = (await req.json().catch(() => ({}))) as { events?: unknown; client?: unknown };
  const from = b.client === "android" ? "android" : /pinet\.com/i.test(req.headers.get("host") ?? "") || /PiBrowser/i.test(req.headers.get("user-agent") ?? "") ? "pi" : "web";
  const events = (Array.isArray(b.events) ? b.events : [])
    .filter((e): e is string => (CLIENT_EVENTS as readonly unknown[]).includes(e))
    .slice(0, 10)
    .map((e) => (e === "open" ? `open_${from}` : e));
  await track(session.uid, events);
  return NextResponse.json({ ok: true });
}
