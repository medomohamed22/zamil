"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { buyWithPi, getQuote, inPiBrowser, readSession, signInInPiBrowser, signInWithPiRedirect } from "@/lib/client/pi";
import { copyText } from "@/lib/client/chatUtils";
import { saveLang } from "@/lib/client/saveLang";
import { track } from "@/lib/client/track";
import { t } from "@/lib/i18n";
import { passFeatures, PASSES, type Limits, type Pass } from "@/lib/planFeatures";
import { Icon } from "./icons";

type Step = "" | "start" | "passes";
type Buying = { phase: "signin" | "quote" | "paying" | "done" | "cancelled" | "error" | "outside"; detail?: string } | null;

const S = {
  en: {
    cta: "Try it free",
    back: "Continue your chats",
    note: "{n} free messages · sign in and pay with Pi",
    startTitle: "How would you like to start?",
    free: "Free trial",
    once: "One time per account",
    freeBig: "{n} messages",
    yes: ["Chat, writing and translation", "Files, calculations and quick information"],
    no: "No images, web search or connected apps",
    after: "Messages up to {c} characters. When they are used up, continue with a pass.",
    or: "Or subscribe and get everything",
    summary: "{m} messages · {i} images · {s} searches a day",
    try: "Try it free",
    subscribe: "Subscribe",
    passesTitle: "Choose your pass",
    passesSub: "Paid once in Pi. No automatic renewal.",
    choose: "Subscribe to {p}",
    close: "Close",
    goBack: "Back",
    outside: "Passes are paid from your Pi wallet. Open this address in the Pi Browser:",
    copy: "Copy the address",
    copied: "Copied",
    begin: "Start chatting",
    failed: "Sign-in didn't complete. Please try again.",
    agree: "By continuing you agree to the",
    and: "and",
  },
  ar: {
    cta: "جرّب مجانًا",
    back: "كمّل محادثاتك",
    note: "{n} رسائل مجانية بحسابك في Pi · والباقات بعملة Pi",
    startTitle: "تحب تبدأ إزاي؟",
    free: "التجربة المجانية",
    once: "مرة واحدة لكل حساب",
    freeBig: "{n} رسائل",
    yes: ["محادثة وكتابة وترجمة", "ملفات وحسابات ومعلومات سريعة"],
    no: "بدون صور أو بحث أو ربط تطبيقات",
    after: "الرسالة لحد {c} حرف. ولما تخلص الرسائل، كمّل بباقة.",
    or: "أو اشترك وخد كل المميزات",
    summary: "{m} رسالة · {i} صور · {s} بحث يوميًا",
    try: "جرّب مجانًا",
    subscribe: "اشترك",
    passesTitle: "اختار باقتك",
    passesSub: "تُدفع مرة واحدة بـ Pi، بدون تجديد تلقائي.",
    choose: "اشترك في {p}",
    close: "إغلاق",
    goBack: "رجوع",
    outside: "الباقات تُدفع من محفظة Pi. افتح العنوان ده في متصفح Pi:",
    copy: "انسخ العنوان",
    copied: "تم النسخ",
    begin: "ابدأ المحادثة",
    failed: "تسجيل الدخول ما اكتملش. حاول مرة تانية.",
    agree: "بالمتابعة أنت توافق على",
    and: "و",
  },
} as const;

/* The open step lives in the address (#start, #passes), so the phone's back button goes one step back. */
const steps = {
  subscribe(cb: () => void) {
    window.addEventListener("hashchange", cb);
    window.addEventListener("popstate", cb);
    return () => {
      window.removeEventListener("hashchange", cb);
      window.removeEventListener("popstate", cb);
    };
  },
  get: (): Step => (window.location.hash === "#start" ? "start" : window.location.hash === "#passes" ? "passes" : ""),
};
const noStore = () => () => {};

export function LandingStart({ lang, limits, trial }: { lang: "en" | "ar"; limits: Record<Pass, Limits>; trial: { messages: number; chars: number } }) {
  const s = S[lang];
  const router = useRouter();
  const step = useSyncExternalStore(steps.subscribe, steps.get, () => "" as Step);
  const signedIn = useSyncExternalStore(noStore, () => readSession() !== null, () => false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pass, setPass] = useState<Pass>("plus");
  const [prices, setPrices] = useState<Partial<Record<Pass, number>> | null>(null);
  const [entering, setEntering] = useState(false);
  const [signInError, setSignInError] = useState(false);
  const [buying, setBuying] = useState<Buying>(null);
  const [copied, setCopied] = useState(false);
  const busy = buying?.phase === "signin" || buying?.phase === "quote" || buying?.phase === "paying";
  const name = (p: Pass) => t(lang, p === "weekly" ? "planWeekly" : p === "plus" ? "planPlus" : "planPro");
  const days = (p: Pass) => t(lang, p === "weekly" ? "days7" : "days30");

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (step && !d.open) d.showModal();
    if (!step && d.open) d.close();
    d.querySelector("[data-scroll]")?.scrollTo(0, 0);
    if (step === "passes") track("view_plans");
  }, [step]);
  // Prices follow the market, so they are read when the sheet opens.
  const wanted = step !== "";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    fetch("/api/pi/plans")
      .then((r) => r.json() as Promise<{ items: { id: string; pi: number | null }[] }>)
      .then((d) => alive && setPrices(Object.fromEntries(d.items.filter((i) => i.pi).map((i) => [i.id, i.pi]))))
      .catch(() => alive && setPrices({}));
    return () => {
      alive = false;
    };
  }, [wanted]);

  const go = (to: Step) => {
    // The chat opens in the language of the page someone started from.
    if (to && !signedIn) saveLang(lang);
    setBuying(null);
    if (to) window.location.hash = to;
    else {
      window.history.replaceState(null, "", window.location.pathname);
      window.dispatchEvent(new Event("popstate"));
    }
  };

  async function tryFree() {
    // Pi Browser signs in by itself on the chat page.
    if (readSession() || inPiBrowser()) return router.push("/chat");
    setEntering(true);
    setSignInError(false);
    try {
      if (await signInWithPiRedirect()) router.push("/chat");
    } catch {
      setSignInError(true);
      setEntering(false);
    }
  }

  async function buy() {
    if (!inPiBrowser()) return setBuying({ phase: "outside" });
    try {
      setBuying({ phase: "signin" });
      await signInInPiBrowser();
      setBuying({ phase: "quote" });
      const quote = await getQuote(pass);
      setBuying({ phase: "paying" });
      const r = await buyWithPi(quote);
      setBuying(r.status === "completed" ? { phase: "done" } : r.status === "cancelled" ? { phase: "cancelled" } : { phase: "error", detail: r.error });
    } catch (e) {
      setBuying({ phase: "error", detail: e instanceof Error ? e.message : "failed" });
    }
  }

  const price = (p: Pass) => (
    <span dir="ltr" className="inline-flex items-baseline gap-1 whitespace-nowrap tabular-nums">
      {prices === null ? <span className="inline-block h-5 w-14 animate-pulse self-center rounded bg-current opacity-15" /> : <b>{prices[p] ?? "—"}</b>}
      <span className="text-[0.7em] font-semibold">π</span>
    </span>
  );
  const main = "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-black px-5 text-[15px] font-bold text-white transition hover:bg-neutral-800 disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-neutral-200";
  const second = "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full border border-black/20 px-5 text-[15px] font-bold transition hover:bg-neutral-50 disabled:opacity-60 dark:border-white/25 dark:hover:bg-neutral-900";
  const round = "flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-900";
  const arrow = `h-4 w-4 ${lang === "ar" ? "rotate-90" : "-rotate-90"}`;

  return (
    <div className="mt-7 lg:mt-10 [@media(max-height:640px)]:mt-4">
      {signedIn ? (
        <Link href="/chat" className={`${main} min-h-14 text-base shadow-xl shadow-black/15 sm:max-w-xs`}>{s.back}</Link>
      ) : (
        <button type="button" onClick={() => go("start")} className={`${main} min-h-14 w-full text-base shadow-xl shadow-black/15 sm:max-w-xs`}>{s.cta}</button>
      )}
      <p className="mt-3 text-center text-[13px] text-neutral-500 sm:text-start [@media(max-height:480px)]:hidden">
        {signedIn ? (
          <button type="button" onClick={() => go("passes")} className="min-h-8 font-semibold underline underline-offset-4">{s.passesTitle}</button>
        ) : (
          s.note.replace("{n}", String(trial.messages))
        )}
      </p>

      <dialog
        ref={dialog}
        aria-labelledby="start-title"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) go("");
        }}
        onClick={(e) => {
          if (e.target === dialog.current && !busy) go("");
        }}
        className="zamil-sheet m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-hidden rounded-t-[1.75rem] bg-white p-0 text-black shadow-2xl backdrop:bg-black/50 md:m-auto md:max-h-[88dvh] md:rounded-[1.75rem] dark:bg-neutral-950 dark:text-white"
        style={{ maxWidth: step === "passes" ? "60rem" : "30rem" }}
      >
        <div className="flex max-h-[92dvh] flex-col md:max-h-[88dvh]">
          <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-4 sm:px-6 sm:pt-5">
            {step === "passes" && !signedIn && (
              <button type="button" disabled={busy} onClick={() => go("start")} aria-label={s.goBack} className={round}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`h-5 w-5 ${lang === "ar" ? "" : "rotate-180"}`}><path d="M9 6l6 6-6 6" /></svg>
              </button>
            )}
            <div className="min-w-0 flex-1 px-1">
              <h2 id="start-title" className="text-xl font-bold">{step === "passes" ? s.passesTitle : s.startTitle}</h2>
              {step === "passes" && <p className="text-[13px] text-neutral-500">{s.passesSub}</p>}
            </div>
            <button type="button" disabled={busy} onClick={() => go("")} aria-label={s.close} className={round}>
              <Icon name="close" className="h-5 w-5" />
            </button>
          </div>

          <div data-scroll className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-2 sm:px-6">
            {step === "passes" ? (
              <>
                {/* Phones: one pass at a time. Wide screens: the three side by side. */}
                <div role="tablist" className="mb-3 grid grid-cols-3 gap-1 rounded-full bg-neutral-100 p-1 md:hidden dark:bg-neutral-900">
                  {PASSES.map((p) => (
                    <button key={p} type="button" role="tab" aria-selected={pass === p} disabled={busy} onClick={() => { setPass(p); setBuying(null); }} className={`min-h-10 rounded-full text-sm font-semibold transition ${pass === p ? "bg-white shadow-sm dark:bg-black" : "text-neutral-500"}`}>
                      {name(p)}
                    </button>
                  ))}
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {PASSES.map((p) => {
                    const on = pass === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        disabled={busy}
                        aria-pressed={on}
                        onClick={() => { setPass(p); setBuying(null); }}
                        className={`flex-col rounded-3xl p-5 text-start transition ${on ? "flex bg-black text-white dark:bg-white dark:text-black" : "hidden border border-black/15 hover:border-black/40 md:flex dark:border-white/20"}`}
                      >
                        <span className="flex w-full items-baseline justify-between gap-2">
                          <span className="text-lg font-bold">{name(p)}</span>
                          <span className="text-xs opacity-70">{days(p)}</span>
                        </span>
                        <span className="mt-1 block text-3xl">{price(p)}</span>
                        <span className="mt-4 block space-y-2">
                          {passFeatures(lang, p, limits[p]).map((f) => (
                            <span key={f} className="flex items-start gap-2 text-[13.5px] leading-5">
                              <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
                              <span>{f}</span>
                            </span>
                          ))}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <section className="rounded-3xl border-2 border-black p-5 dark:border-white">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold">{s.free}</h3>
                    <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-[11px] font-semibold dark:bg-neutral-900">{s.once}</span>
                  </div>
                  <p className="mt-1 text-3xl font-bold">{s.freeBig.replace("{n}", String(trial.messages))}</p>
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {s.yes.map((x) => (
                      <li key={x} className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{x}</li>
                    ))}
                    <li className="flex items-center gap-2 text-neutral-500"><Icon name="close" className="h-4 w-4 shrink-0" />{s.no}</li>
                  </ul>
                  <p className="mt-3 text-xs leading-5 text-neutral-500">{s.after.replace("{c}", String(trial.chars))}</p>
                </section>
                <h3 className="mb-2 mt-5 text-sm font-bold">{s.or}</h3>
                <ul className="overflow-hidden rounded-3xl border border-black/15 dark:border-white/20">
                  {PASSES.map((p) => (
                    <li key={p} className="border-b border-black/10 last:border-0 dark:border-white/10">
                      <button type="button" onClick={() => { setPass(p); go("passes"); }} className="flex w-full items-center gap-3 px-4 py-3 text-start transition hover:bg-neutral-50 dark:hover:bg-neutral-900">
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-bold">
                            {name(p)} <span className="text-xs font-medium text-neutral-500">· {days(p)}</span>
                          </span>
                          <span className="block text-xs leading-5 text-neutral-500">
                            {s.summary.replace("{m}", String(limits[p].message)).replace("{i}", String(limits[p].image)).replace("{s}", String(limits[p].search))}
                          </span>
                        </span>
                        <span className="text-lg">{price(p)}</span>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={arrow}><path d="M6 9l6 6 6-6" /></svg>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="shrink-0 border-t border-black/10 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 dark:border-white/10">
            {buying?.phase === "outside" && (
              <div role="status" className="mb-3 rounded-2xl bg-neutral-100 p-3 text-sm leading-6 dark:bg-neutral-900">
                {s.outside}
                <span className="mt-2 flex items-center gap-2">
                  <bdi dir="ltr" className="min-w-0 flex-1 truncate rounded-full bg-white px-3 py-2 text-center text-[13px] font-semibold dark:bg-black">{window.location.host}</bdi>
                  <button type="button" onClick={() => void copyText(window.location.origin).then(setCopied)} className="min-h-9 shrink-0 rounded-full bg-black px-4 text-xs font-bold text-white dark:bg-white dark:text-black">
                    {copied ? s.copied : s.copy}
                  </button>
                </span>
              </div>
            )}
            {buying?.phase === "done" && <p role="status" className="mb-3 flex items-center gap-2 text-sm font-semibold text-green-700 dark:text-green-400"><Icon name="check" className="h-4 w-4" />{t(lang, "payDone")}</p>}
            {buying?.phase === "error" && <p role="alert" className="mb-3 text-sm text-red-600">{t(lang, buying.detail === "lower_than_current" ? "payLower" : buying.detail === "payments_paused" ? "payPaused" : "payError")}</p>}
            {buying?.phase === "cancelled" && <p role="status" className="mb-3 text-sm text-neutral-500">{t(lang, "payCancelled")}</p>}
            {signInError && <p role="alert" className="mb-3 text-sm text-red-600">{s.failed}</p>}
            <div className="flex gap-2.5">
              {step === "passes" ? (
                buying?.phase === "done" ? (
                  <Link href="/chat" className={main}>{s.begin}</Link>
                ) : (
                  <button type="button" disabled={busy} onClick={() => void buy()} className={main}>
                    {buying?.phase === "signin" ? t(lang, "signingIn") : buying?.phase === "quote" ? t(lang, "payPreparing") : buying?.phase === "paying" ? t(lang, "payConfirmInWallet") : <>{s.choose.replace("{p}", name(pass))} · {price(pass)}</>}
                  </button>
                )
              ) : (
                <>
                  <button type="button" disabled={entering} onClick={() => void tryFree()} className={main}>{entering ? t(lang, "signingIn") : s.try}</button>
                  <button type="button" disabled={entering} onClick={() => go("passes")} className={second}>{s.subscribe}</button>
                </>
              )}
            </div>
            <p className="mt-2.5 text-center text-[11px] text-neutral-500">
              {s.agree} <Link href="/terms" className="underline">{t(lang, "termsOfService")}</Link> {s.and}{lang === "en" ? " " : ""}<Link href="/privacy" className="underline">{t(lang, "privacyPolicy")}</Link>
            </p>
          </div>
        </div>
      </dialog>
    </div>
  );
}
