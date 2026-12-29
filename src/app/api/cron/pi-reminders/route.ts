import { NextResponse, type NextRequest } from "next/server";
import { reportText, type DayReport } from "@/lib/adminTools";
import { aiConfig } from "@/lib/ai/config";
import { sweepUploads } from "@/lib/server/uploads";
import { noteSecurity } from "@/lib/server/security";
import { pushToUsers } from "@/lib/server/push";
import { agentDb, notifyPi, piAppForHost, piDb, sameSecret } from "@/lib/server/pi";

/**
 * GET /api/cron/pi-reminders — daily (Vercel Cron).
 *  1. Reminds users whose pass ends within 48 hours (Pi in-app notifications).
 *  2. Housekeeping: deletes old usage counters, unused quotes, stale rate windows.
 *  3. Storage alert: when the database passes ZAMIL_DB_ALERT_MB (default 400 MB of
 *     the free plan's 500 MB), logs a warning and notifies ZAMIL_ADMIN_UID in Pi.
 *  4. The owner's morning report: yesterday in one line, inside Zamil and as a notification.
 *     This daily database call also keeps a free Supabase project from pausing.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!sameSecret(req.headers.get("authorization"), secret ? `Bearer ${secret}` : undefined)) {
    noteSecurity("bad_secret", req.headers, "cron");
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
  // The Android app too (when Firebase is set up).
  for (const u of due) {
    await pushToUsers([u.uid], {
      title: { en: "Your Zamil pass ends soon", ar: "باقة زميل تنتهي قريبًا" },
      body: {
        en: `Zamil ${u.plan} ends on ${u.plan_until.slice(0, 10)}. Renew to keep your limits.`,
        ar: `تنتهي باقة ${u.plan} في ${u.plan_until.slice(0, 10)}. جدّدها لتحتفظ بحدودك.`,
      },
      channel: "plan",
    });
  }
  if (due.length) await piDb("expiry_notified", { uids: due.map((u) => u.uid) });

  const cleanup = await piDb<{ usage: number; quotes: number; rate: number; db_bytes: number; chat_bytes: number }>("cleanup", {}).catch(
    () => null,
  );
  await agentDb("cleanup", {}).catch(() => null);
  await sweepUploads();
  const owner = process.env.ZAMIL_ADMIN_UID?.split(",")[0].trim();
  const report = owner && (await aiConfig(true)).report ? await agentDb<DayReport>("admin_report", {}).catch(() => null) : null;
  if (owner && report) {
    const words = { ar: reportText(report, "ar"), en: reportText(report, "en") };
    // The key makes a second run of the same day send nothing.
    const sent = await agentDb<{ already?: boolean }>("admin_message", { uid: owner, ...words, key: `report-${report.day}` }).catch(() => null);
    if (sent && !sent.already) {
      await notifyPi(app, [{ user_uid: owner, title: "Zamil: yesterday", body: words.en, subroute: "/admin" }]);
      await pushToUsers([owner], { title: { ar: "زميل: تقرير أمس", en: "Zamil: yesterday" }, body: words, channel: "plan" }).catch(() => undefined);
    }
  }
  const alertMb = Number(process.env.ZAMIL_DB_ALERT_MB) || 400;
  const dbMb = cleanup ? Math.round(cleanup.db_bytes / 1_048_576) : null;
  let alerted = false;
  if (dbMb !== null && dbMb >= alertMb) {
    console.warn(`[zamil] database is ${dbMb} MB (alert at ${alertMb} MB)`);
    const admin = process.env.ZAMIL_ADMIN_UID?.split(",")[0].trim();
    if (admin) {
      alerted =
        (await notifyPi(app, [
          { user_uid: admin, title: "Zamil storage alert", body: `Database is ${dbMb} MB (alert at ${alertMb} MB).`, subroute: "/chat" },
        ])) > 0;
    }
  }
  return NextResponse.json({ due: due.length, delivered, cleanup, dbMb, alerted });
}
