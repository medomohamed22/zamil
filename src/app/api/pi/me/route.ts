import { NextResponse, type NextRequest } from "next/server";
import type { BetaMe, BetaState } from "@/lib/beta";
import { isBeta } from "@/lib/edition";
import { modelChoices } from "@/lib/server/beta";
import { agentDb, betaDb, catalog, FREE_TRIAL, piDb, authSession, tierLimits, VIDEO_SECONDS, type PiUser } from "@/lib/server/pi";

/** POST /api/pi/me — the signed-in user's plan, today's usage, limits, recent payments and a waiting note. { seenNote } marks a note as read. */
export async function POST(req: NextRequest) {
  const session = await authSession(req.headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  const seen = Number(((await req.json().catch(() => null)) as { seenNote?: unknown } | null)?.seenNote);
  try {
    if (Number.isSafeInteger(seen) && seen > 0) {
      await agentDb("note_seen", { uid: session.uid, note: seen }, req.signal);
      return NextResponse.json({ ok: true });
    }
    const [status, payments, beta] = await Promise.all([
      piDb<{ user: PiUser; used: Record<string, number>; note?: { id: number; ar: string; en: string } | null } | null>("quota_status", { uid: session.uid }, req.signal),
      piDb<unknown[]>("payments_list", { uid: session.uid }, req.signal),
      isBeta() ? betaDb<BetaState>("state", { uid: session.uid }, req.signal) : null,
    ]);
    if (!status) return NextResponse.json({ error: "auth_required" }, { status: 401 });
    const limits = tierLimits();
    return NextResponse.json(
      { ...(beta ? { beta: { limit: beta.limit, spent: beta.spent, stop: beta.stop, models: modelChoices(session.uid, beta) } satisfies BetaMe } : {}), user: status.user, note: status.note ?? null, used: status.used ?? {}, limits: limits[status.user.tier], allLimits: limits, catalog: catalog().map((c) => ({ id: c.id, days: c.days })), videoSeconds: VIDEO_SECONDS, trialInputChars: FREE_TRIAL.inputChars, payments },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "upstream_error" }, { status: 502 });
  }
}
