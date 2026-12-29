"use client";

import { useEffect, useState } from "react";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";

interface Report {
  kinds: { kind: string; n: number; people: number; last: string; place: string }[];
  csp: { place: string; n: number }[];
  alerts: { kind: string; n: number; people: number; at: string }[];
}
const L = {
  en: {
    title: "Security, last 7 days", quiet: "Nothing suspicious.", opened: "This page was opened {n} times from {p} networks, last {t}. A phone changes networks often; if it wasn't you, change ZAMIL_SESSION_SECRET in Vercel: that signs everyone out.", alerts: "Alerts", row: "{n} times · {p} visitors · last {t}", csp: "What the new page policy would block (watching only)",
    kinds: { bad_token: "Forged sign-in tokens", login_failed: "Failed sign-ins", admin_refused: "Tried to open the owner's pages", bad_secret: "Tried internal addresses", payment_rejected: "Rejected payments", rate_limited: "Repeated requests blocked" },
  },
  ar: {
    title: "الأمان، آخر ٧ أيام", quiet: "لا يوجد شيء مريب.", opened: "فُتحت هذه الصفحة {n} مرة من {p} شبكة، آخرها {t}. الهاتف يغيّر الشبكات كثيرًا، لكن إذا لم تكن أنت فغيّر ZAMIL_SESSION_SECRET في Vercel، وهذا يسجّل خروج الجميع.", alerts: "تنبيهات", row: "المرات: {n} · الزوار: {p} · آخر مرة {t}", csp: "ما ستمنعه سياسة الصفحات الجديدة (مراقبة فقط)",
    kinds: { bad_token: "رموز دخول مزوّرة", login_failed: "محاولات دخول فاشلة", admin_refused: "محاولة فتح صفحات الإدارة", bad_secret: "محاولات على عناوين داخلية", payment_rejected: "دفعات مرفوضة", rate_limited: "طلبات متكررة تم منعها" },
  },
} as const;

/** Refused attempts, for the owner. */
export function AdminSecurity({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [r, setR] = useState<Report | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch("/api/admin/security", { method: "POST", headers: piAuthHeader() })
      .then((x) => (x.ok ? (x.json() as Promise<Report>) : null))
      .then((x) => alive && x && setR(x))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!r) return null;
  const name = (k: string) => (s.kinds as Record<string, string>)[k] ?? k;
  const when = (t: string) => new Date(t).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const row = (x: { n: number; people: number }, t: string) => s.row.replace("{n}", String(x.n)).replace("{p}", String(x.people)).replace("{t}", when(t));
  const opened = r.kinds.find((k) => k.kind === "admin_open");
  const kinds = r.kinds.filter((k) => k.kind !== "admin_open");
  const small = "text-xs text-neutral-500 dark:text-neutral-400";
  return (
    <section className={`mt-3 rounded-2xl border bg-white p-4 dark:bg-neutral-950 ${r.alerts.length ? "border-red-300 dark:border-red-900" : "border-black/10 dark:border-white/15"}`}>
      <h2 className="text-sm font-bold">{s.title}</h2>
      {r.alerts.length > 0 && (
        <div className="mt-3 rounded-xl bg-red-50 p-3 dark:bg-red-950/40">
          <p className="text-xs font-bold text-red-700 dark:text-red-300">{s.alerts}</p>
          {r.alerts.map((a) => (
            <p key={`${a.kind}${a.at}`} className="mt-1 text-sm">{name(a.kind)} <span className={small}>{row(a, a.at)}</span></p>
          ))}
        </div>
      )}
      {kinds.length === 0 && <p className={`mt-2 ${small}`}>{s.quiet}</p>}
      <ul className="mt-3 space-y-2">
        {kinds.map((k) => (
          <li key={k.kind} className="text-sm">
            <p className="font-semibold">{name(k.kind)}</p>
            <p className={small}>{row(k, k.last)} · <bdi dir="ltr">{k.place}</bdi></p>
          </li>
        ))}
      </ul>
      {opened && <p className={`mt-3 leading-5 ${small}`}>{s.opened.replace("{n}", String(opened.n)).replace("{p}", String(opened.people)).replace("{t}", when(opened.last))}</p>}
      {r.csp.length > 0 && (
        <details className="mt-3">
          <summary className={`cursor-pointer ${small}`}>{s.csp} ({r.csp.length})</summary>
          <ul dir="ltr" className="mt-2 space-y-1 text-left text-xs">
            {r.csp.map((c) => <li key={c.place}>{c.place} · {c.n}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
