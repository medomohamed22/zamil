import type { NextRequest } from "next/server";
import { clientIp, rateLimit } from "@/lib/server/rateLimit";
import { noteSecurity } from "@/lib/server/security";

/**
 * POST /api/csp-report — browsers tell us what our Content-Security-Policy would block. Only the rule and the
 * blocked site's name are counted: no page address, no user, nothing else of the report.
 */
export async function POST(req: NextRequest) {
  const done = new Response(null, { status: 204 });
  if (!rateLimit(`csp:${clientIp(req.headers)}`, 60, 3_600_000).ok) return done;
  if (Number(req.headers.get("content-length")) > 16_384) return done;
  const b = (await req.json().catch(() => null)) as { "csp-report"?: Record<string, unknown> } | null;
  const r = b?.["csp-report"];
  const rule = String(r?.["effective-directive"] ?? r?.["violated-directive"] ?? "").split(" ")[0];
  if (!/^[a-z-]{5,24}$/.test(rule)) return done;
  const blocked = String(r?.["blocked-uri"] ?? "");
  let site = /^[a-z-]{2,16}$/.test(blocked) ? blocked : "";
  if (!site) {
    try {
      site = new URL(blocked).host.slice(0, 50) || new URL(blocked).protocol;
    } catch {
      return done;
    }
  }
  noteSecurity("csp", req.headers, `${rule} ${site}`);
  return done;
}
