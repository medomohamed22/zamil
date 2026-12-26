import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { agentDb } from "@/lib/server/pi";
import { isPageId } from "@/lib/server/pages";
import { clientIp, sharedLimit } from "@/lib/server/rateLimit";

/** POST /api/pages/report { id, reason } — anyone can report a published page; three different people hide it. */
export async function POST(req: NextRequest) {
  const ip = clientIp(req.headers);
  if (!(await sharedLimit("report", ip, 10, 3_600_000)).ok) return NextResponse.json({ ok: true });
  const b = (await req.json().catch(() => ({}))) as { id?: unknown; reason?: unknown };
  if (!isPageId(b.id)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  // Only a fingerprint is kept, so one person counts once.
  const who = createHash("sha256").update(`${process.env.ZAMIL_SESSION_SECRET ?? ""}:${ip}`).digest("hex").slice(0, 32);
  await agentDb("space", { do: "page_report", id: b.id, who, reason: typeof b.reason === "string" ? b.reason.slice(0, 300) : "" }).catch(() => undefined);
  return NextResponse.json({ ok: true });
}
