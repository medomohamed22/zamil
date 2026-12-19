import { NextResponse, type NextRequest } from "next/server";
import { notifyPi, piAppForHost, piDb } from "@/lib/server/pi";

/**
 * GET /api/cron/pi-reminders — daily (Vercel Cron). Reminds users whose pass
 * ends within 48 hours, through Pi in-app notifications (Mainnet app).
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const app = piAppForHost(null);
  const due = await piDb<{ uid: string; plan: string; plan_until: string }[]>("expiring", { hours: 48 });
  const delivered = await notifyPi(
    app,
    due.map((u) => ({
      user_uid: u.uid,
      title: "Your Zamil pass ends soon",
      body: `Zamil ${u.plan} ends on ${u.plan_until.slice(0, 10)}. Renew in Settings → Plans to keep your limits.`,
      subroute: "/chat",
    })),
  );
  if (due.length) await piDb("expiry_notified", { uids: due.map((u) => u.uid) });
  return NextResponse.json({ due: due.length, delivered });
}
