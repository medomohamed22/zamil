import { after, NextResponse, type NextRequest } from "next/server";
import { runTask, validTick } from "@/lib/server/tasks";
import { noteSecurity } from "@/lib/server/security";
import { agentDb } from "@/lib/server/pi";

export const maxDuration = 300;

/** Tasks worked on by one function at a time (they mostly wait on the network). */
const PARALLEL = 4;

/**
 * POST /api/tasks/tick — called by the database every minute when something is
 * due, and by a run that needs a fresh function. Signed and short-lived.
 */
export async function POST(req: NextRequest) {
  if (!validTick(req.headers)) {
    noteSecurity("bad_secret", req.headers, "tasks/tick");
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await agentDb("tick", {});
  after(() => Promise.allSettled(Array.from({ length: PARALLEL }, () => runTask())));
  return NextResponse.json({ ok: true }, { status: 202 });
}
