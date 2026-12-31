import { isBeta } from "@/lib/edition";
import { learnFromDislike } from "@/lib/server/lessons";
import { after, NextResponse, type NextRequest } from "next/server";
import { authSession } from "@/lib/server/pi";
import { REASONS, saveDislike, type Reason } from "@/lib/server/quality";
import { sharedLimit } from "@/lib/server/rateLimit";

/**
 * POST /api/feedback { reason, comment?, share?, question?, answer?, tools?, client? } — why a reply was disliked.
 * The message and reply are read only when share is true, and cleaned of personal details before they are kept.
 */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!(await sharedLimit("feedback", session.uid, 20, 3_600_000)).ok) return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 20_000) : undefined);
  if (!(REASONS as readonly unknown[]).includes(b.reason)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const share = b.share === true;
  try {
    const r = await saveDislike(session.uid, {
      reason: b.reason as Reason,
      comment: str(b.comment),
      ...(share ? { question: str(b.question), answer: str(b.answer) } : {}),
      tools: b.tools,
      client: b.client === "android" ? "android" : "web",
    });
    if (isBeta() && r.ok) after(() => learnFromDislike(r.id, r.cleaned));
    return NextResponse.json({ ok: r.ok });
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
