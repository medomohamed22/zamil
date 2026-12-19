import { NextResponse, type NextRequest } from "next/server";
import { clientIp } from "@/lib/server/rateLimit";
import { callerOf, dailyLimits, quotaStatus } from "@/lib/server/quota";
import { billingConfigured } from "@/lib/server/billing";

/**
 * POST /api/ai/usage — today's usage on the shared key for the caller
 * (signed-in account via Authorization: Bearer, else this IP as a guest).
 */
export async function POST(req: NextRequest) {
  const shared = Boolean(process.env.META_API_KEY?.trim());
  const caller = callerOf(req.headers, clientIp(req.headers));
  const status = shared ? await quotaStatus(caller, req.signal) : null;
  const tier = status?.tier ?? (caller.token ? "user" : "guest");
  return NextResponse.json(
    { shared, tier, used: status?.used ?? {}, limits: status?.limits ?? dailyLimits()[tier], billing: billingConfigured(), proLimits: dailyLimits().pro },
    { headers: { "Cache-Control": "no-store" } },
  );
}
