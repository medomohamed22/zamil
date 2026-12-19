import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/server/rateLimit";
import { callerOf, dailyLimits, isAllowedEmail, quotaStatus, userFromToken } from "@/lib/server/quota";

/**
 * POST /api/ai/usage — today's usage on the shared key for the caller
 * (signed-in account via Authorization: Bearer, else this IP as a guest).
 */
export async function POST(req: NextRequest) {
  const shared = Boolean(process.env.META_API_KEY?.trim());
  const caller = callerOf(req.headers, clientIp(req.headers));
  const user = caller.token ? await userFromToken(caller.token, req.signal) : null;
  const allowed = Boolean(user) && isAllowedEmail(user?.email);
  const status = shared && allowed ? await quotaStatus(caller, req.signal) : null;
  const tier = status?.tier ?? (caller.token ? "user" : "guest");
  return NextResponse.json(
    { shared, allowed, signedIn: Boolean(user), tier, used: status?.used ?? {}, limits: status?.limits ?? dailyLimits()[tier] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
