"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PASSWORD_MIN } from "@/lib/beta";
import { betaSignIn } from "@/lib/client/pi";
import { detectInitialLang, type UILang } from "@/lib/i18n";

const L = {
  en: {
    title: "Welcome to Zamil", sub: "The test version. Sign in with the details you were given.", login: "Username", password: "Password", go: "Sign in", busy: "One moment…",
    newTitle: "Choose your own password", newSub: `The first one was temporary. At least ${PASSWORD_MIN} characters, and not your username.`, next: "New password", again: "The new password again", save: "Save and start", show: "Show", hide: "Hide", privacy: "What we keep and see",
    errors: { bad_login: "The username or password isn't right.", rate_limited: "Too many tries. Wait a few minutes.", disabled: "This account is stopped. Ask the person who gave it to you.", expired: "This account's test period is over. Ask the person who gave it to you.", weak_password: `Choose another: at least ${PASSWORD_MIN} characters, different from the old one, without your username.`, mismatch: "The two passwords aren't the same.", other: "Couldn't sign in. Try again." },
  },
  ar: {
    title: "أهلًا بك في زميل", sub: "نسخة الاختبار. ادخل بالبيانات التي استلمتها.", login: "اسم المستخدم", password: "كلمة المرور", go: "دخول", busy: "لحظة…",
    newTitle: "اختر كلمة مرور خاصة بك", newSub: `الأولى كانت مؤقتة. اكتب ${PASSWORD_MIN} أحرف على الأقل، ولا تضع فيها اسم المستخدم.`, next: "كلمة المرور الجديدة", again: "اكتبها مرة أخرى", save: "حفظ والبدء", show: "إظهار", hide: "إخفاء", privacy: "ما نحفظه وما نراه",
    errors: { bad_login: "اسم المستخدم أو كلمة المرور غير صحيحة.", rate_limited: "محاولات كثيرة. انتظر بضع دقائق.", disabled: "هذا الحساب متوقف. تواصل مع من أعطاه لك.", expired: "انتهت مدة اختبار هذا الحساب. تواصل مع من أعطاه لك.", weak_password: `اختر غيرها: ${PASSWORD_MIN} أحرف على الأقل، ومختلفة عن القديمة، وبدون اسم المستخدم.`, mismatch: "كلمتا المرور غير متطابقتين.", other: "تعذّر الدخول. حاول مرة أخرى." },
  },
} as const;
const field = "mt-1.5 min-h-12 w-full rounded-2xl border border-black/20 bg-transparent px-4 text-base dark:border-white/25";

/** Sign-in of the test edition, and its first page. */
export function BetaSignIn({ lang: given, onDone }: { lang?: UILang; onDone?: () => void }) {
  const [lang, setLang] = useState<UILang>(given ?? "en");
  useEffect(() => {
    // The saved language is known only in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!given) setLang(detectInitialLang());
  }, [given]);
  const s = L[lang];
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<"in" | "new">("in");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<keyof typeof s.errors | null>(null);

  const go = async () => {
    if (step === "new" && next !== again) return setError("mismatch");
    setBusy(true);
    setError(null);
    try {
      const r = await betaSignIn(login, password, step === "new" ? next : undefined);
      if (r === "change") setStep("new");
      else if (onDone) onDone();
      else window.location.assign(new URLSearchParams(window.location.search).get("next") === "/admin" ? "/admin" : "/chat");
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setError(code in s.errors ? (code as keyof typeof s.errors) : "other");
    } finally {
      setBusy(false);
    }
  };
  const type = show ? "text" : "password";
  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="flex min-h-full flex-col items-center justify-center px-6 py-10">
      <form className="w-full max-w-sm" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <p className="font-display text-4xl font-semibold leading-none" dir="ltr" lang="en">Zamil</p>
        <h1 className="mt-6 text-2xl font-bold">{step === "in" ? s.title : s.newTitle}</h1>
        <p className="mt-2 text-[15px] leading-7 text-neutral-600 dark:text-neutral-400">{step === "in" ? s.sub : s.newSub}</p>
        {step === "in" ? (
          <>
            <label className="mt-6 block text-sm font-semibold">{s.login}
              <input dir="ltr" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required maxLength={30} value={login} onChange={(e) => setLogin(e.target.value)} className={field} />
            </label>
            <label className="mt-4 block text-sm font-semibold">{s.password}
              <input dir="ltr" name="password" type={type} autoComplete="current-password" required maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
            </label>
          </>
        ) : (
          <>
            {/* Lets a password manager keep the new password under the right name. */}
            <input type="text" name="username" autoComplete="username" value={login} readOnly hidden />
            <label className="mt-6 block text-sm font-semibold">{s.next}
              <input dir="ltr" name="new-password" type={type} autoComplete="new-password" required minLength={PASSWORD_MIN} maxLength={200} value={next} onChange={(e) => setNext(e.target.value)} className={field} />
            </label>
            <label className="mt-4 block text-sm font-semibold">{s.again}
              <input dir="ltr" name="new-password-again" type={type} autoComplete="new-password" required maxLength={200} value={again} onChange={(e) => setAgain(e.target.value)} className={field} />
            </label>
          </>
        )}
        <button type="button" onClick={() => setShow((v) => !v)} className="mt-1 min-h-11 text-sm underline underline-offset-4">{show ? s.hide : s.show}</button>
        {error && <p role="alert" className="mt-2 text-sm leading-6 text-red-600 dark:text-red-400">{s.errors[error]}</p>}
        <button type="submit" disabled={busy} className="mt-3 min-h-12 w-full rounded-full bg-black px-6 font-bold text-white disabled:opacity-50 dark:bg-white dark:text-black">{busy ? s.busy : step === "in" ? s.go : s.save}</button>
        <p className="mt-6 text-center text-sm"><Link href="/privacy" className="inline-flex min-h-11 items-center text-neutral-600 underline underline-offset-4 dark:text-neutral-400">{s.privacy}</Link></p>
      </form>
    </main>
  );
}
