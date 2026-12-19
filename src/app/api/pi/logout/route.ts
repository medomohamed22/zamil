import { NextResponse, type NextRequest } from "next/server";
import { revokeSession, sessionFromHeaders } from "@/lib/server/pi";

/**
 * POST /api/pi/logout — revokes the token that sent it, so a copy left on the
 * device (or taken from it) stops working. Always answers ok: signing out on
 * the device happens either way.
 */
export async function POST(req: NextRequest) {
  const session = sessionFromHeaders(req.headers);
  if (session) await revokeSession(session).catch(() => {});
  return NextResponse.json({ ok: true });
}
