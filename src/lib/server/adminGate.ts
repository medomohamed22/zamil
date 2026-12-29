import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin";
import { authSession, sessionAge } from "./pi";
import { sharedLimit } from "./rateLimit";
import { noteSecurity } from "./security";

/** The owner's pages need a sign-in from the last day: an old copied token opens the chat at most, never these. */
export const ADMIN_FRESH_S = 24 * 3600;
const PER_HOUR = 600;

/** For the owner's addresses: null when it is the owner, otherwise the answer to send. */
export async function ownerOnly(headers: Headers, place: string): Promise<NextResponse | null> {
  const session = await authSession(headers);
  if (!session) return NextResponse.json({ error: "auth_required" }, { status: 401 });
  if (!isAdmin(session)) {
    noteSecurity("admin_refused", headers, place);
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (sessionAge(session) > ADMIN_FRESH_S) return NextResponse.json({ error: "sign_in_again" }, { status: 401 });
  if (!(await sharedLimit("admin", session.uid, PER_HOUR, 3_600_000, 10)).ok) {
    noteSecurity("rate_limited", headers, place);
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  return null;
}
