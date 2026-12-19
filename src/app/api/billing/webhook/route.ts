import { NextResponse, type NextRequest } from "next/server";
import { planFromEvent, storePlan, verifyWebhook } from "@/lib/server/billing";

/**
 * POST /api/billing/webhook — Polar events (Standard Webhooks signature).
 * subscription.* events update the user's plan in Supabase.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.POLAR_WEBHOOK_SECRET ?? "";
  const body = await req.text();
  if (!verifyWebhook(body, req.headers, secret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 403 });
  }
  let event: { type?: string; data?: Record<string, unknown> };
  try {
    event = JSON.parse(body) as typeof event;
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const plan = planFromEvent(event as Parameters<typeof planFromEvent>[0]);
  if (plan && !(await storePlan(plan))) {
    // Non-2xx makes Polar retry later.
    return NextResponse.json({ error: "store_failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
