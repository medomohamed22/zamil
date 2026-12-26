"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { detectInitialLang, type UILang } from "@/lib/i18n";
import { piAuthHeader } from "@/lib/client/pi";
import { AdminAi } from "./AdminAi";
import { AdminQuality } from "./AdminQuality";
import { AdminSecurity } from "./AdminSecurity";
import { AdminPages } from "./AdminPages";
import { AdminInsights } from "./AdminInsights";
import type { DayStats } from "@/lib/admin";

interface Stats {
  generated_at: string;
  piUsd: number | null;
  users: {
    total: number;
    new_today: number;
    new_7d: number;
    active_today: number;
    active_7d: number;
    with_notifications: number;
  };
  tiers: Record<string, number>;
  usage_today: Record<string, number>;
  payments: {
    completed_30d: number;
    pi_30d: number;
    completed_all: number;
    pi_all: number;
    by_item_30d: Record<string, { n: number; pi: number }>;
    recent: {
      username: string;
      item: string;
      amount_pi: number;
      status: string;
      network: string | null;
      ts: string;
    }[];
  };
  daily: (DayStats & {
    cost: { tokens: number; media: number; total: number };
  })[];
  storage: { db_bytes: number; chat_bytes: number; chats: number };
}

const L = {
  en: {
    title: "Zamil admin",
    refresh: "Refresh",
    back: "Back to chat",
    signIn: "Sign in with Pi in the app first, then open this page again.",
    forbidden: "This page is only for the app owner.",
    error: "Couldn't load the numbers. Try again.",
    users: "Users",
    newToday: "new today",
    active: "Active today",
    last7: "in 7 days",
    revenue: "Revenue (30 days)",
    payments: "payments",
    cost: "AI cost today",
    cost14: "in 14 days",
    storage: "Database",
    of: "of",
    chats: "synced chats",
    plans: "Plans now",
    usageToday: "Usage today",
    daily: "Last 14 days",
    day: "Day",
    newUsers: "New",
    activeShort: "Active",
    messages: "Messages",
    images: "Images",
    costShort: "Cost",
    recent: "Recent payments",
    user: "User",
    item: "Item",
    amount: "Amount",
    status: "Status",
    when: "When",
    none: "Nothing yet.",
    note: "Cost is an estimate from recorded tokens, images, searches and videos at list prices. The spending table above is exact per call.",
    allTime: "all time",
    notify: "with notifications on",
    paid: "paid",
  },
  ar: {
    title: "لوحة تحكم زميل",
    refresh: "تحديث",
    back: "رجوع للمحادثة",
    signIn: "سجّل دخول بـ Pi من التطبيق الأول، وبعدين افتح الصفحة دي تاني.",
    forbidden: "الصفحة دي لصاحب التطبيق بس.",
    error: "مقدرتش أجيب الأرقام. جرّب تاني.",
    users: "المستخدمين",
    newToday: "جديد النهارده",
    active: "نشطين النهارده",
    last7: "في 7 أيام",
    revenue: "الإيرادات (30 يوم)",
    payments: "عملية دفع",
    cost: "تكلفة الذكاء الاصطناعي النهارده",
    cost14: "في 14 يوم",
    storage: "قاعدة البيانات",
    of: "من",
    chats: "محادثة متزامنة",
    plans: "الباقات دلوقتي",
    usageToday: "استهلاك النهارده",
    daily: "آخر 14 يوم",
    day: "اليوم",
    newUsers: "جديد",
    activeShort: "نشط",
    messages: "رسائل",
    images: "صور",
    costShort: "التكلفة",
    recent: "آخر المدفوعات",
    user: "المستخدم",
    item: "الباقة",
    amount: "المبلغ",
    status: "الحالة",
    when: "الوقت",
    none: "لسه مفيش.",
    note: "التكلفة تقديرية من التوكنز والصور والبحث والفيديو المسجلين، بالأسعار الرسمية. جدول المصروف فوق أدق لأنه بيتحسب لكل طلب.",
    allTime: "الإجمالي",
    notify: "مفعّلين الإشعارات",
    paid: "مدفوع",
  },
} as const;

const KIND_LABEL: Record<UILang, Record<string, string>> = {
  en: {
    message: "Messages",
    image: "Images",
    code: "Code runs",
    smart: "Expert answers",
    deep: "Deep answers",
    search: "Web searches",
    video: "Videos",
  },
  ar: {
    message: "رسائل",
    image: "صور",
    code: "تشغيل كود",
    smart: "ردود الخبير",
    deep: "ردود عميقة",
    search: "بحث في الويب",
    video: "فيديو",
  },
};

const usd = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`;
const pi = (n: number) =>
  `${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })} π`;
const MB = 1_048_576;
const FREE_DB_MB = 500;

function Card({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950">
      <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
        {label}
      </p>
      <p dir="ltr" className="mt-1 text-2xl font-bold tabular-nums">
        {value}
      </p>
      {sub && (
        <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
          {sub}
        </p>
      )}
    </div>
  );
}

export function AdminView() {
  // English on the server render; the saved language right after hydration.
  const [lang, setLang] = useState<UILang>("en");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLang(detectInitialLang());
  }, []);
  const s = L[lang];
  const [state, setState] = useState<{
    status: "loading" | "ok" | "signin" | "forbidden" | "error";
    data?: Stats;
  }>({ status: "loading" });

  const load = useCallback(async () => {
    const headers = piAuthHeader();
    if (!headers.Authorization) {
      setState({ status: "signin" });
      return;
    }
    setState((prev) => ({ ...prev, status: prev.data ? "ok" : "loading" }));
    try {
      const res = await fetch("/api/admin/stats", { method: "POST", headers });
      if (res.status === 401) return setState({ status: "signin" });
      if (res.status === 403) return setState({ status: "forbidden" });
      if (!res.ok) return setState({ status: "error" });
      setState({ status: "ok", data: (await res.json()) as Stats });
    } catch {
      setState({ status: "error" });
    }
  }, []);

  useEffect(() => {
    // First load of the dashboard numbers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const d = state.data;
  const today = d?.daily.at(-1);
  const cost14 = d?.daily.reduce((n, x) => n + x.cost.total, 0) ?? 0;
  const maxMsgs = Math.max(1, ...(d?.daily.map((x) => x.messages) ?? [1]));
  const dbMb = d ? d.storage.db_bytes / MB : 0;
  const paid = d
    ? Object.entries(d.tiers)
        .filter(([k]) => k !== "free")
        .reduce((n, [, v]) => n + v, 0)
    : 0;

  return (
    <div
      dir={lang === "ar" ? "rtl" : "ltr"}
      lang={lang}
      className="min-h-dvh bg-neutral-50 text-neutral-900 dark:bg-black dark:text-neutral-100"
    >
      <div className="mx-auto w-full max-w-5xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{s.title}</h1>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="min-h-10 rounded-full bg-black px-4 text-sm font-semibold text-white dark:bg-white dark:text-black"
            >
              {s.refresh}
            </button>
            <Link
              href="/chat"
              className="flex min-h-10 items-center rounded-full border border-black/15 px-4 text-sm font-semibold dark:border-white/20"
            >
              {s.back}
            </Link>
          </div>
        </div>

        {state.status === "loading" && (
          <p className="mt-10 text-sm text-neutral-500">…</p>
        )}
        {state.status === "signin" && (
          <p className="mt-10 text-sm">{s.signIn}</p>
        )}
        {state.status === "forbidden" && (
          <p className="mt-10 text-sm">{s.forbidden}</p>
        )}
        {state.status === "error" && (
          <p className="mt-10 text-sm text-red-600">{s.error}</p>
        )}

        {d && (
          <>
            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Card
                label={s.users}
                value={String(d.users.total)}
                sub={`+${d.users.new_today} ${s.newToday} · +${d.users.new_7d} ${s.last7}`}
              />
              <Card
                label={s.active}
                value={String(d.users.active_today)}
                sub={`${d.users.active_7d} ${s.last7}`}
              />
              <Card
                label={s.revenue}
                value={pi(d.payments.pi_30d)}
                sub={`${d.payments.completed_30d} ${s.payments}${d.piUsd ? ` · ≈ ${usd(d.payments.pi_30d * d.piUsd)}` : ""} · ${s.allTime} ${pi(d.payments.pi_all)}`}
              />
              <Card
                label={s.cost}
                value={usd(today?.cost.total ?? 0)}
                sub={`${usd(cost14)} ${s.cost14}`}
              />
            </div>

            <div className="mt-3 grid gap-3 lg:grid-cols-3">
              <section className="rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950">
                <h2 className="text-sm font-bold">{s.storage}</h2>
                <p dir="ltr" className="mt-2 text-sm tabular-nums">
                  {dbMb.toFixed(1)} MB {s.of} {FREE_DB_MB} MB
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900">
                  <div
                    className={`h-full rounded-full ${dbMb > FREE_DB_MB * 0.8 ? "bg-red-600" : "bg-black dark:bg-white"}`}
                    style={{
                      width: `${Math.min(100, (dbMb / FREE_DB_MB) * 100)}%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                  {d.storage.chats} {s.chats} ·{" "}
                  {(d.storage.chat_bytes / MB).toFixed(1)} MB
                </p>
              </section>
              <section className="rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950">
                <h2 className="text-sm font-bold">{s.plans}</h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {["free", "weekly", "plus", "pro"].map((k) => (
                    <li key={k} className="flex justify-between">
                      <span className="capitalize">{k}</span>
                      <span className="tabular-nums">{d.tiers[k] ?? 0}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                  {paid} {s.paid} · {d.users.with_notifications} {s.notify}
                </p>
              </section>
              <section className="rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950">
                <h2 className="text-sm font-bold">{s.usageToday}</h2>
                <ul className="mt-2 space-y-1 text-sm">
                  {Object.keys(KIND_LABEL.en).map((k) => (
                    <li key={k} className="flex justify-between">
                      <span>{KIND_LABEL[lang][k]}</span>
                      <span className="tabular-nums">
                        {k === "video"
                          ? (today?.videos ?? 0)
                          : (d.usage_today[k] ?? 0)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <AdminSecurity lang={lang} />
            <AdminPages lang={lang} />
            <AdminQuality lang={lang} />
            <AdminInsights lang={lang} />

            <AdminAi lang={lang} />

            <section className="mt-3 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950">
              <h2 className="text-sm font-bold">{s.daily}</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-[13px] sm:min-w-[34rem] sm:text-sm">
                  <thead>
                    <tr className="text-start text-xs text-neutral-500 dark:text-neutral-400">
                      <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                        {s.day}
                      </th>
                      <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                        {s.newUsers}
                      </th>
                      <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                        {s.activeShort}
                      </th>
                      <th className="px-1 sm:w-2/5 py-1.5 sm:px-2 text-start font-semibold">
                        {s.messages}
                      </th>
                      <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                        {s.images}
                      </th>
                      <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                        {s.costShort}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...d.daily].reverse().map((x) => (
                      <tr
                        key={x.day}
                        className="border-t border-black/5 dark:border-white/10"
                      >
                        <td className="px-1 py-1.5 sm:px-2 tabular-nums">
                          <span dir="ltr">{x.day.slice(5)}</span>
                        </td>
                        <td className="px-1 py-1.5 sm:px-2 tabular-nums">
                          {x.new_users}
                        </td>
                        <td className="px-1 py-1.5 sm:px-2 tabular-nums">{x.active}</td>
                        <td className="px-1 py-1.5 sm:px-2">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full max-sm:hidden bg-neutral-100 dark:bg-neutral-900">
                              <div
                                className="h-full rounded-full bg-black dark:bg-white"
                                style={{
                                  width: `${(x.messages / maxMsgs) * 100}%`,
                                }}
                              />
                            </div>
                            <span className="tabular-nums sm:min-w-10 sm:text-end">
                              {x.messages}
                            </span>
                          </div>
                        </td>
                        <td className="px-1 py-1.5 sm:px-2 tabular-nums">{x.images}</td>
                        <td className="px-1 py-1.5 sm:px-2 tabular-nums">
                          <span dir="ltr">{usd(x.cost.total)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                {s.note}
              </p>
            </section>

            <section className="mt-3 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950">
              <h2 className="text-sm font-bold">{s.recent}</h2>
              {d.payments.recent.length === 0 ? (
                <p className="mt-2 text-sm text-neutral-500">{s.none}</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-[13px] sm:min-w-[30rem] sm:text-sm">
                    <thead>
                      <tr className="text-xs text-neutral-500 dark:text-neutral-400">
                        <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                          {s.user}
                        </th>
                        <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                          {s.item}
                        </th>
                        <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                          {s.amount}
                        </th>
                        <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                          {s.status}
                        </th>
                        <th className="px-1 py-1.5 sm:px-2 text-start font-semibold">
                          {s.when}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.payments.recent.map((p, i) => (
                        <tr
                          key={i}
                          className="border-t border-black/5 dark:border-white/10"
                        >
                          <td className="px-1 py-1.5 sm:px-2">
                            <span dir="ltr" className="[overflow-wrap:anywhere]">@{p.username}</span>
                          </td>
                          <td className="px-1 py-1.5 sm:px-2 capitalize">{p.item}</td>
                          <td className="px-1 py-1.5 sm:px-2 tabular-nums">
                            <span dir="ltr" className="whitespace-nowrap">{pi(p.amount_pi)}</span>
                          </td>
                          <td className="px-1 py-1.5 sm:px-2">
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold sm:px-2 sm:text-xs ${
                                p.status === "completed"
                                  ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300"
                                  : "bg-neutral-100 dark:bg-neutral-900"
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                          <td className="px-1 py-1.5 sm:px-2 tabular-nums text-neutral-500">
                            <span dir="ltr">
                              {new Date(p.ts).toLocaleString(
                                lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB",
                                {
                                  day: "numeric",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <p dir="ltr" className="mt-3 text-xs text-neutral-400">
              {new Date(d.generated_at).toLocaleString()}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
