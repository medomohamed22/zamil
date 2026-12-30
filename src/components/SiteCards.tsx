"use client";

import { useCallback, useEffect, useState } from "react";
import { connectSite, siteCall } from "@/lib/client/sites";
import type { UILang } from "@/lib/i18n";
import type { SiteCard, SiteRow } from "@/lib/sites";

const L = {
  en: {
    signin: "You sign in on its own page. Zamil never sees your password, and asks you before every action that changes, makes or spends something.",
    key: "This site works with a key. Paste it here, not in the chat: it is stored encrypted and the AI never sees it.", none: "This site needs no sign-in.",
    only: "Connect only sites you know. What you ask Zamil to do there is sent to that site.", keyLabel: "Key", connect: "Connect {n}", opening: "Opening…", waiting: "Finish signing in on the page that opened, then come back here.", again: "Open it again",
    connected: "{n} is connected · {t} tools", start: "See what it can do", ask: "{n} is connected now. What can you do with it for me? A short list, in simple words.",
    err: { bad_key: "The site didn't accept this key.", rate_limited: "Too many tries. Wait a little.", other: "Couldn't connect. Try again in a minute." },
    title: "Other sites", note: "Connect any site that has an MCP address, here or by pasting its instructions in the chat.", address: "MCP address (https://…)", add: "Add", expired: "Signed out", fresh: "Not connected", tools: "{t} tools", askEach: "Ask me before each action", askLess: "Off: it only asks before deleting or overwriting.", allowed: "{n} always allowed", forget: "Ask again for all", refresh: "Update tools", remove: "Disconnect", removeSure: "Disconnect {n}?", yes: "Yes", no: "No", load: "Couldn't load. Try again.",
  },
  ar: {
    signin: "تسجّل الدخول في صفحة الموقع نفسه. زميل لا يرى كلمة مرورك، ويسألك قبل أي عملية تغيّر شيئًا أو تنشئه أو تستهلك رصيدًا.",
    key: "هذا الموقع يعمل بمفتاح. الصقه هنا وليس في المحادثة: يُحفظ مشفّرًا ولا يراه الذكاء الاصطناعي.", none: "هذا الموقع لا يحتاج تسجيل دخول.",
    only: "اربط المواقع التي تعرفها فقط. ما تطلب من زميل تنفيذه هناك يُرسل إلى ذلك الموقع.", keyLabel: "المفتاح", connect: "ربط {n}", opening: "جارٍ الفتح…", waiting: "أكمل تسجيل الدخول في الصفحة التي فُتحت، ثم ارجع إلى هنا.", again: "افتحها مرة أخرى",
    connected: "تم ربط {n} · عدد الأدوات {t}", start: "ماذا يستطيع أن يفعل؟", ask: "تم ربط {n}. ماذا تستطيع أن تفعل لي به؟ قائمة قصيرة بكلمات بسيطة.",
    err: { bad_key: "لم يقبل الموقع هذا المفتاح.", rate_limited: "محاولات كثيرة. انتظر قليلًا.", other: "تعذّر الربط. حاول مرة أخرى بعد دقيقة." },
    title: "مواقع أخرى", note: "اربط أي موقع له عنوان MCP، من هنا أو بلصق تعليماته في المحادثة.", address: "عنوان MCP ‏(https://…)", add: "إضافة", expired: "انتهى الدخول", fresh: "غير مربوط", tools: "عدد الأدوات {t}", askEach: "اسألني قبل كل عملية", askLess: "عند الإيقاف يسألك قبل الحذف أو الاستبدال فقط.", allowed: "مسموح دائمًا: {n}", forget: "اسأل عن الكل من جديد", refresh: "تحديث الأدوات", remove: "فصل", removeSure: "فصل {n}؟", yes: "نعم", no: "لا", load: "تعذّر التحميل. حاول مرة أخرى.",
  },
} as const;
const main = "min-h-11 rounded-full bg-black px-5 text-sm font-bold text-white disabled:opacity-40 dark:bg-white dark:text-black";
const btn = "min-h-10 rounded-full border border-black/15 px-4 text-xs font-semibold disabled:opacity-40 dark:border-white/20";
const small = "text-xs leading-5 text-neutral-500 dark:text-neutral-400";
const iso = (x: string) => `\u2068${x}\u2069`;
const errorOf = (e: unknown) => (e instanceof Error && (e.message === "bad_key" || e.message === "rate_limited") ? e.message : "other");

/** Connect one site: used by the card in the chat and by Settings. */
function Connect({ site, lang, onConnected }: { site: SiteCard; lang: UILang; onConnected: (tools: number) => void }) {
  const s = L[lang];
  const [key, setKey] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "waiting">("idle");
  const [error, setError] = useState<keyof typeof s.err | null>(null);
  // Back from the sign-in tab: is it connected now?
  useEffect(() => {
    if (state !== "waiting") return;
    let alive = true;
    const look = async () => {
      if (document.visibilityState !== "visible") return;
      const row = await siteCall<{ sites: SiteRow[] }>({ op: "list" }).then((r) => r.sites.find((x) => x.id === site.id), () => undefined);
      if (alive && row?.status === "connected") onConnected(row.tools);
    };
    const timer = setInterval(() => void look(), 4_000);
    const stop = setTimeout(() => clearInterval(timer), 15 * 60_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      alive = false;
      clearInterval(timer);
      clearTimeout(stop);
      document.removeEventListener("visibilitychange", look);
    };
  }, [state, site.id, onConnected]);
  const go = async () => {
    setState("busy");
    setError(null);
    try {
      const r = await connectSite(site.id, site.needs === "key" ? key : undefined);
      setKey("");
      if (r.opened) setState("waiting");
      else onConnected(r.tools ?? 0);
    } catch (e) {
      setError(errorOf(e));
      setState("idle");
    }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <p className={small}>{s[site.needs]} {s.only}</p>
      {site.needs === "key" && <label className="mt-3 block text-xs font-semibold">{s.keyLabel}<input dir="ltr" type="password" autoComplete="off" required maxLength={4000} value={key} onChange={(e) => setKey(e.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-black/20 bg-transparent px-3 text-base dark:border-white/25" /></label>}
      {state === "waiting" && <p role="status" className="mt-3 text-sm font-semibold">{s.waiting}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{s.err[error]}</p>}
      <button type="submit" disabled={state === "busy" || (site.needs === "key" && !key.trim())} className={`mt-3 ${state === "waiting" ? btn : `w-full ${main}`}`}>{state === "busy" ? s.opening : state === "waiting" ? s.again : s.connect.replace("{n}", iso(site.name))}</button>
    </form>
  );
}

/** In the chat: agree to a site and sign in to it. */
export function SiteConnectCard({ site, lang, onAsk }: { site: SiteCard; lang: UILang; onAsk?: (text: string) => void }) {
  const s = L[lang];
  const [tools, setTools] = useState<number | null>(null);
  // An old card in an old chat: say so if it has been connected since.
  useEffect(() => {
    let alive = true;
    siteCall<{ sites: SiteRow[] }>({ op: "list" }).then((r) => {
      const row = r.sites.find((x) => x.id === site.id);
      if (alive && row?.status === "connected") setTools(row.tools);
    }, () => undefined);
    return () => {
      alive = false;
    };
  }, [site.id]);
  return (
    <section aria-label={site.name} className="mt-3 max-w-md rounded-3xl border border-black/10 p-4 dark:border-white/15">
      <p className="text-base font-bold"><bdi>{site.name}</bdi></p>
      <p dir="ltr" className={`mb-2 break-all text-start ${small}`}>{site.host}</p>
      {tools === null ? <Connect site={site} lang={lang} onConnected={setTools} /> : (
        <>
          <p role="status" className="text-sm font-semibold text-green-700 dark:text-green-400">{s.connected.replace("{n}", iso(site.name)).replace("{t}", String(tools))}</p>
          {onAsk && <button type="button" onClick={() => onAsk(s.ask.replace("{n}", site.name))} className={`mt-3 ${btn}`}>{s.start}</button>}
        </>
      )}
    </section>
  );
}

/** Settings: every connected site, and adding one by its address. */
export function SitesCard({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [rows, setRows] = useState<SiteRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows((await siteCall<{ sites: SiteRow[] }>({ op: "list" })).sites);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    // First load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    try {
      await siteCall(body);
    } catch (e) {
      setError(s.err[errorOf(e)]);
    }
    await load();
    setBusy(false);
  };
  const add = async () => {
    setBusy(true);
    setError("");
    try {
      const { site } = await siteCall<{ site: SiteCard }>({ op: "add", url });
      setUrl("");
      setOpen(site.id);
      await load();
    } catch (e) {
      setError(s.err[errorOf(e)]);
    }
    setBusy(false);
  };
  return (
    <section aria-label={s.title} className="mt-5 rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-black sm:p-5">
      <h3 className="text-base font-bold">{s.title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{s.note}</p>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <input dir="ltr" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={2000} aria-label={s.address} placeholder="https://mcp.example.com" value={url} onChange={(e) => setUrl(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-black/20 bg-transparent px-3 text-base dark:border-white/25" />
        <button type="submit" disabled={busy || !url.trim()} className={main}>{s.add}</button>
      </form>
      {(error || failed) && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error || s.load}</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-3 divide-y divide-black/10 dark:divide-white/10">
          {rows.map((r) => (
            <li key={r.id} className="py-3">
              <p className="flex items-baseline justify-between gap-3"><bdi className="font-semibold">{r.name}</bdi><span className={small}>{r.status === "connected" ? s.tools.replace("{t}", String(r.tools)) : r.status === "expired" ? s.expired : s.fresh}</span></p>
              <p dir="ltr" className={`break-all text-start ${small}`}>{r.host}</p>
              {r.status === "connected" ? (
                <>
                  <label className="mt-2 flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={r.ask} disabled={busy} onChange={(e) => void run({ op: "ask", id: r.id, ask: e.target.checked })} className="h-5 w-5 accent-black dark:accent-white" />{s.askEach}</label>
                  {!r.ask && <p className={small}>{s.askLess}</p>}
                </>
              ) : open === r.id ? <div className="mt-2"><Connect site={r} lang={lang} onConnected={() => { setOpen(null); void load(); }} /></div> : null}
              {sure === r.id ? (
                <div className="mt-2 flex items-center gap-2"><span className="text-sm font-semibold">{s.removeSure.replace("{n}", iso(r.name))}</span><button type="button" disabled={busy} className={`${btn} border-transparent bg-red-600 text-white dark:border-transparent`} onClick={() => void run({ op: "remove", id: r.id }).then(() => setSure(null))}>{s.yes}</button><button type="button" className={btn} onClick={() => setSure(null)}>{s.no}</button></div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  {r.status !== "connected" && open !== r.id && <button type="button" className={btn} onClick={() => setOpen(r.id)}>{s.connect.replace("{n}", iso(r.name))}</button>}
                  {r.status === "connected" && <button type="button" disabled={busy} className={btn} onClick={() => void run({ op: "refresh", id: r.id })}>{s.refresh}</button>}
                  {r.allowed > 0 && <button type="button" disabled={busy} className={btn} onClick={() => void run({ op: "forget", id: r.id })}>{s.allowed.replace("{n}", String(r.allowed))} · {s.forget}</button>}
                  <button type="button" disabled={busy} className={`${btn} text-red-600 dark:text-red-400`} onClick={() => setSure(r.id)}>{s.remove}</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
