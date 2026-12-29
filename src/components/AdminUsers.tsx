"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { costName, itemLabel, money, USER_FILTERS, USER_SORTS, type AdminUserDetail, type AdminUserRow, type UserFilter, type UserSort } from "@/lib/adminUsers";
import { piAuthHeader } from "@/lib/client/pi";
import { eventName } from "@/lib/events";
import type { UILang } from "@/lib/i18n";
import { ActionDialog, type Action } from "./AdminActions";
import { Icon } from "./icons";

const L = {
  en: {
    search: "Search by username", total: "{n} people", none: "No one matches.", more: "Show more", error: "Couldn't load. Try again.", retry: "Try again", back: "All people",
    filters: { all: "Everyone", active: "Active, 7 days", pass: "Has a pass", free: "No pass", paid: "Ever paid", silent: "Never wrote", trial_done: "Trial finished", saw_plans: "Saw the plans, didn't buy", stalled: "Unfinished purchase", expiring: "Ends in 3 days", lapsed: "Didn't renew" },
    sorts: { last: "Last activity", new: "Newest", cost: "Highest cost" }, sort: "Sort by", profit: "Profit", profitHint: "all paid − all cost", gift: "Send a gift", message: "Send a message", group: "Message this group",
    joined: "Joined", seen: "Last activity", messages: "Messages", images: "Pictures", searches: "Searches", apps: "App actions", cost: "Cost", paid: "Paid", days30: "30 days", allTime: "all time",
    until: "Pass until {d}", trial: "{n} free messages used", extraM: "{n} extra messages until {d}", extraI: "{n} extra pictures until {d}", notify: "Pi notifications on",
    costs: "What they cost you, 30 days", calls: "{n} calls", noCost: "Nothing spent in 30 days.", daily: "Day by day, 30 days", day: "Day", noDays: "No activity in 30 days.",
    timeline: "What they did, with the time", features: "Features and screens, 30 days", times: "{n}×", saved: "What they keep in Zamil",
    has: { chats: "Chats", files: "Library files", assistants: "Assistants", schedules: "Active schedules", pages: "Published pages", skills: "Skills" },
    what: { signup: "Joined Zamil", task: "Background task", file: "Added a file to the library", page: "Published a page" },
    payment: { completed: "Bought {i}", approved: "Paying for {i}", cancelled: "Didn't finish buying {i}" },
    made: { image: "Made a picture", file: "Made a file", design: "Made a design", other: "Made something" },
    note: "Counts, times and amounts only. What people write, and the names of their files, are never shown here. Days follow Cairo time.",
  },
  ar: {
    search: "ابحث باسم المستخدم", total: "العدد: {n}", none: "لا يوجد مستخدم مطابق.", more: "عرض المزيد", error: "تعذّر التحميل. حاول مرة أخرى.", retry: "حاول مرة أخرى", back: "كل المستخدمين",
    filters: { all: "الكل", active: "نشط خلال 7 أيام", pass: "لديه باقة", free: "بدون باقة", paid: "دفع من قبل", silent: "لم يكتب شيئًا", trial_done: "أنهى التجربة", saw_plans: "شاهد الباقات ولم يشترِ", stalled: "شراء لم يكتمل", expiring: "تنتهي خلال 3 أيام", lapsed: "لم يجدد" },
    sorts: { last: "آخر نشاط", new: "الأحدث تسجيلًا", cost: "الأعلى تكلفة" }, sort: "الترتيب", profit: "الربح", profitHint: "كل ما دفعه − كل تكلفته", gift: "إرسال هدية", message: "إرسال رسالة", group: "راسل هذه المجموعة",
    joined: "التسجيل", seen: "آخر نشاط", messages: "الرسائل", images: "الصور", searches: "البحث", apps: "التطبيقات", cost: "التكلفة", paid: "المدفوع", days30: "30 يومًا", allTime: "الإجمالي",
    until: "الباقة سارية حتى {d}", trial: "الرسائل المجانية المستخدمة: {n}", extraM: "رسائل إضافية: {n} حتى {d}", extraI: "صور إضافية: {n} حتى {d}", notify: "إشعارات Pi مفعّلة",
    costs: "تكلفته عليك خلال 30 يومًا", calls: "العدد: {n}", noCost: "لا توجد تكلفة خلال 30 يومًا.", daily: "يومًا بيوم خلال 30 يومًا", day: "اليوم", noDays: "لا يوجد نشاط خلال 30 يومًا.",
    timeline: "ماذا فعل، مع الوقت", features: "الميزات والصفحات خلال 30 يومًا", times: "{n}×", saved: "ما يحتفظ به في زميل",
    has: { chats: "المحادثات", files: "ملفات المكتبة", assistants: "المساعدون", schedules: "المواعيد النشطة", pages: "الصفحات المنشورة", skills: "المهارات" },
    what: { signup: "سجّل في زميل", task: "مهمة في الخلفية", file: "أضاف ملفًا إلى المكتبة", page: "نشر صفحة" },
    payment: { completed: "اشترى {i}", approved: "يدفع مقابل {i}", cancelled: "لم يكمل شراء {i}" },
    made: { image: "أنشأ صورة", file: "أنشأ ملفًا", design: "أنشأ تصميمًا", other: "أنشأ شيئًا" },
    note: "أعداد وأوقات ومبالغ فقط. لا يظهر هنا أبدًا ما يكتبه الناس ولا أسماء ملفاتهم. الأيام بتوقيت القاهرة.",
  },
} as const;

const box = "rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-neutral-950";
const small = "text-xs text-neutral-500 dark:text-neutral-400";
const pi = (n: number) => `${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })} π`;

const profit = (usd: number, micros: number) => {
  const n = Number(usd) - Number(micros) / 1e6;
  return `${n < 0 ? "−" : ""}$${Math.abs(n) < 0.01 && n !== 0 ? Math.abs(n).toFixed(4) : Math.abs(n).toFixed(2)}`;
};

async function ask<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

function dates(lang: UILang) {
  const loc = lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  return {
    day: (t: string) => new Date(t).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Cairo" }),
    time: (t: string) => new Date(t).toLocaleString(loc, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Cairo" }),
  };
}

function Tier({ tier, lang }: { tier: string; lang: UILang }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${tier === "free" ? "bg-neutral-100 dark:bg-neutral-900" : "bg-black text-white dark:bg-white dark:text-black"}`}>{itemLabel(tier, lang)}</span>;
}
const Num = ({ children }: { children: React.ReactNode }) => <bdi dir="ltr" className="tabular-nums">{children}</bdi>;

/** People: a list that loads 25 at a time, and one person's details when opened. */
export function AdminUsers({ lang, open, onOpen, first = "all" }: { lang: UILang; open: string | null; onOpen: (uid: string | null) => void; first?: UserFilter }) {
  const s = L[lang];
  const d = dates(lang);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<UserFilter>(first);
  const [sort, setSort] = useState<UserSort>("last");
  const [list, setList] = useState<{ total: number; users: AdminUserRow[] } | null>(null);
  const [state, setState] = useState<"busy" | "ok" | "error">("busy");
  const [action, setAction] = useState<Action | null>(null);
  const turn = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const mine = ++turn.current;
      setState("busy");
      try {
        const r = await ask<{ total: number; users: AdminUserRow[] }>({ q, filter, sort, offset });
        // An older answer that comes late must not replace a newer one.
        if (mine !== turn.current) return;
        setList((prev) => (offset && prev ? { total: r.total, users: [...prev.users, ...r.users.filter((x) => !prev.users.some((y) => y.uid === x.uid))] } : r));
        setState("ok");
      } catch {
        if (mine === turn.current) setState("error");
      }
    },
    [q, filter, sort],
  );
  useEffect(() => {
    // Typing waits a moment, so a name is one question to the database and not one per letter.
    const t = setTimeout(() => void load(0), q ? 400 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  if (open) return <Person key={open} uid={open} lang={lang} onBack={() => onOpen(null)} />;
  return (
    <section className={`mt-4 ${box}`}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1">
          <span className="sr-only">{s.search}</span>
          <Icon name="search" className="pointer-events-none absolute start-3.5 top-3 h-4 w-4 text-neutral-500" />
          <input type="search" value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} placeholder={s.search} dir="auto" className="min-h-10 w-full rounded-full border border-black/15 bg-transparent ps-10 pe-4 text-base sm:text-sm dark:border-white/20" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className={small}>{s.sort}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as UserSort)} className="min-h-10 rounded-full border border-black/15 bg-white px-3 text-base sm:text-sm dark:border-white/20 dark:bg-neutral-950">
            {USER_SORTS.map((x) => <option key={x} value={x}>{s.sorts[x]}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {USER_FILTERS.map((x) => (
          <button key={x} type="button" aria-pressed={filter === x} onClick={() => setFilter(x)} className={`min-h-9 rounded-full px-3.5 text-xs font-semibold ${filter === x ? "bg-black text-white dark:bg-white dark:text-black" : "border border-black/15 dark:border-white/20"}`}>{s.filters[x]}</button>
        ))}
      </div>
      {list && (
        <div className="mt-3 flex min-h-9 items-center gap-3">
          <p className={small}>{s.total.replace("{n}", String(list.total))}</p>
          {!q && list.total > 0 && <button type="button" onClick={() => setAction({ type: "message", filter, name: s.filters[filter] })} className="ms-auto min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold dark:border-white/20">{s.group}</button>}
        </div>
      )}
      {state === "error" && <p role="alert" className="mt-3 text-sm text-red-600">{s.error}</p>}
      {list && list.users.length === 0 && state === "ok" && <p className="mt-4 text-sm text-neutral-500">{s.none}</p>}
      <ul className={`mt-1 divide-y divide-black/5 dark:divide-white/10 ${state === "busy" && list ? "opacity-60" : ""}`}>
        {(list?.users ?? []).map((u) => (
          <li key={u.uid}>
            <button type="button" onClick={() => onOpen(u.uid)} className="w-full rounded-xl px-1 py-3 text-start hover:bg-neutral-50 dark:hover:bg-neutral-900">
              <span className="flex items-center gap-2">
                <bdi dir="ltr" className="min-w-0 truncate font-semibold">@{u.username ?? "?"}</bdi>
                <Tier tier={u.tier} lang={lang} />
                <span className={`ms-auto shrink-0 ${small}`}>{d.time(u.last_seen_at)}</span>
              </span>
              <span className={`mt-1 flex flex-wrap gap-x-4 gap-y-0.5 ${small}`}>
                <span>{s.messages} <Num>{u.messages}</Num></span>
                <span>{s.images} <Num>{u.images}</Num></span>
                <span>{s.cost} <Num>{money(u.micros)}</Num></span>
                {(u.payments > 0 || u.all_micros > 0) && <span>{s.profit} <Num>{profit(u.paid_usd, u.all_micros)}</Num></span>}
                {u.payments > 0 && <span className="font-semibold text-green-700 dark:text-green-400">{s.paid} <Num>{pi(u.paid_pi)}</Num></span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!list && state === "busy" && <p className="mt-4 text-sm text-neutral-500">…</p>}
      {(state === "error" || (list && list.users.length < list.total)) && (
        <button type="button" disabled={state === "busy"} onClick={() => void load(state === "error" ? 0 : (list?.users.length ?? 0))} className="mt-3 min-h-10 rounded-full border border-black/15 px-4 text-sm font-semibold disabled:opacity-50 dark:border-white/20">{state === "error" ? s.retry : s.more}</button>
      )}
      <p className={`mt-4 leading-5 ${small}`}>{s.note}</p>
      {action && <ActionDialog action={action} lang={lang} onClose={() => setAction(null)} onDone={() => undefined} />}
    </section>
  );
}

function Person({ uid, lang, onBack }: { uid: string; lang: UILang; onBack: () => void }) {
  const s = L[lang];
  const d = dates(lang);
  const [p, setP] = useState<AdminUserDetail | null>(null);
  const [bad, setBad] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    ask<AdminUserDetail>({ uid }).then((x) => alive && setP(x), () => alive && setBad(true));
    return () => {
      alive = false;
    };
  }, [uid, turn]);

  const back = (
    <button type="button" onClick={onBack} className="mt-4 flex min-h-10 items-center gap-1.5 rounded-full border border-black/15 px-4 text-sm font-semibold dark:border-white/20">
      <Icon name={lang === "ar" ? "chevron-right" : "chevron-left"} className="h-4 w-4" />
      {s.back}
    </button>
  );
  if (!p) return <>{back}<p className={`mt-4 text-sm ${bad ? "text-red-600" : "text-neutral-500"}`}>{bad ? s.error : "…"}</p></>;

  const u = p.user;
  const cost = p.costs.reduce((n, c) => n + c.micros, 0);
  const sum = (k: "messages" | "images") => p.days.reduce((n, x) => n + Number(x[k]), 0);
  const facts = [
    `${s.joined} ${d.time(u.created_at)}`,
    `${s.seen} ${d.time(u.last_seen_at)}`,
    u.tier !== "free" && u.plan_until && s.until.replace("{d}", d.day(u.plan_until)),
    u.free_used > 0 && s.trial.replace("{n}", String(u.free_used)),
    u.extra_messages > 0 && s.extraM.replace("{n}", String(u.extra_messages)).replace("{d}", d.day(u.extra_messages_until ?? "")),
    u.extra_images > 0 && s.extraI.replace("{n}", String(u.extra_images)).replace("{d}", d.day(u.extra_images_until ?? "")),
    u.notify && s.notify,
  ].filter(Boolean) as string[];
  const did = (t: AdminUserDetail["timeline"][number]): string => {
    if (t.what === "event") return eventName(t.item ?? "", lang);
    if (t.what === "payment") return (s.payment[t.status as keyof typeof s.payment] ?? "{i}").replace("{i}", itemLabel(t.item ?? "", lang));
    if (t.what === "made") return s.made[t.item as keyof typeof s.made] ?? s.made.other;
    return s.what[t.what as keyof typeof s.what] ?? t.what;
  };
  const card = (label: string, value: string, sub: string) => (
    <div className={box}>
      <p className={`font-semibold ${small}`}>{label}</p>
      <p dir="ltr" className="mt-1 text-xl font-bold tabular-nums rtl:text-right">{value}</p>
      <p className={small}>{sub}</p>
    </div>
  );
  const th = "px-1 py-1.5 text-start font-semibold sm:px-2";
  const td = "px-1 py-1.5 tabular-nums sm:px-2";
  const kept = (Object.keys(s.has) as (keyof typeof s.has)[]).filter((k) => p.has[k] > 0);

  return (
    <>
      {back}
      <section className={`mt-3 ${box}`}>
        <h2 className="flex items-center gap-2 text-lg font-bold"><bdi dir="ltr" className="min-w-0 truncate">@{u.username ?? "?"}</bdi><Tier tier={u.tier} lang={lang} /></h2>
        <ul className={`mt-2 space-y-1 ${small}`}>{facts.map((f) => <li key={f}>{f}</li>)}</ul>
        <div className="mt-4 flex flex-wrap gap-2">
          {(["gift", "message"] as const).map((type) => <button key={type} type="button" onClick={() => setAction({ type, uid: u.uid, name: `@${u.username ?? "?"}` })} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${type === "gift" ? "bg-black text-white dark:bg-white dark:text-black" : "border border-black/15 dark:border-white/20"}`}>{s[type]}</button>)}
        </div>
        {action && <ActionDialog action={action} lang={lang} onClose={() => setAction(null)} onDone={() => setTurn((n) => n + 1)} />}
      </section>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {card(s.profit, profit(p.paid.usd, p.costs.reduce((n, c) => n + Number(c.all_micros), 0)), s.profitHint)}
        {card(s.cost, money(cost), s.days30)}
        {card(s.paid, pi(p.paid.pi), `$${Number(p.paid.usd).toFixed(2)} · ${s.allTime}`)}
        {card(s.messages, String(sum("messages")), s.days30)}
        {card(s.images, String(sum("images")), s.days30)}
      </div>
      <div className="mt-3 grid items-start gap-3 lg:grid-cols-2">
        <section className={box}>
          <h3 className="text-sm font-bold">{s.timeline}</h3>
          <ul className="mt-3 space-y-2.5">
            {p.timeline.map((t, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                <span className={t.what === "payment" && t.status === "completed" ? "font-semibold text-green-700 dark:text-green-400" : ""}>
                  {did(t)}
                  {t.pi !== null && <> · <Num>{pi(t.pi)}</Num></>}
                  {Number(t.micros) > 0 && <> · <Num>{money(Number(t.micros))}</Num></>}
                </span>
                <time dateTime={t.at} className={`shrink-0 ${small}`}>{d.time(t.at)}</time>
              </li>
            ))}
          </ul>
        </section>
        <div className="space-y-3">
          <section className={box}>
            <h3 className="text-sm font-bold">{s.costs}</h3>
            {cost === 0 && <p className={`mt-2 ${small}`}>{s.noCost}</p>}
            <ul className="mt-3 space-y-2.5">
              {p.costs.filter((c) => c.micros > 0).map((c) => (
                <li key={c.kind} className="text-sm">
                  <span className="flex justify-between gap-3"><span>{costName(c.kind, lang)} <span className={small}>{s.calls.replace("{n}", String(c.calls))}</span></span><Num>{money(c.micros)}</Num></span>
                  <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-900"><span className="block h-full rounded-full bg-black dark:bg-white" style={{ width: `${Math.max(2, (c.micros / cost) * 100)}%` }} /></span>
                </li>
              ))}
            </ul>
          </section>
          <section className={box}>
            <h3 className="text-sm font-bold">{s.features}</h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {p.events.map((e) => <li key={e.event} className="rounded-full bg-neutral-100 px-3 py-1 text-xs dark:bg-neutral-900">{eventName(e.event, lang)} <Num>{s.times.replace("{n}", String(e.n))}</Num></li>)}
            </ul>
            {kept.length > 0 && (
              <>
                <h4 className="mt-4 text-xs font-bold">{s.saved}</h4>
                <p className={`mt-1 ${small}`}>{kept.map((k) => `${s.has[k]}: ${p.has[k]}`).join(" · ")}</p>
              </>
            )}
          </section>
        </div>
      </div>
      <section className={`mt-3 ${box}`}>
        <h3 className="text-sm font-bold">{s.daily}</h3>
        {p.days.length === 0 ? <p className={`mt-2 ${small}`}>{s.noDays}</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-[13px] sm:text-sm">
              <thead><tr className={small}>{[s.day, s.messages, s.images, s.searches, s.apps, s.cost].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {p.days.map((x) => (
                  <tr key={x.day} className="border-t border-black/5 dark:border-white/10">
                    <td className={td}><Num>{x.day.slice(5)}</Num></td><td className={td}>{x.messages}</td><td className={td}>{x.images}</td><td className={td}>{x.searches}</td><td className={td}>{x.apps}</td><td className={td}><Num>{money(x.micros)}</Num></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={`mt-3 leading-5 ${small}`}>{s.note}</p>
      </section>
    </>
  );
}
