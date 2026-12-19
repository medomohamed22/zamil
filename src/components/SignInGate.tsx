"use client";

import Link from "next/link";
import { t, type UILang } from "@/lib/i18n";
import { GoogleSignIn } from "./GoogleSignIn";

/** Shown instead of the chat until the user signs in with Google. */
export function SignInGate({ lang, onSignIn }: { lang: UILang; onSignIn: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-black font-display text-3xl font-bold text-white dark:bg-white dark:text-black">
        Z
      </span>
      <h2 className="mt-6 text-2xl font-bold">{t(lang, "gateTitle")}</h2>
      <p className="mt-2 max-w-sm leading-8 text-neutral-600 dark:text-neutral-400">{t(lang, "gateBody")}</p>
      <div className="mt-6 w-full max-w-xs">
        <GoogleSignIn
          lang={lang}
          fallback={
            <button
              type="button"
              onClick={onSignIn}
              className="flex min-h-12 w-full items-center justify-center rounded-full bg-black px-5 text-sm font-semibold text-white dark:bg-white dark:text-black"
            >
              {t(lang, "signInGoogle")}
            </button>
          }
        />
      </div>
      <p className="mt-6 text-xs text-neutral-500">
        {t(lang, "gateAgree")}{" "}
        <Link href="/terms" className="underline">{t(lang, "termsOfService")}</Link>
        {" · "}
        <Link href="/privacy" className="underline">{t(lang, "privacyPolicy")}</Link>
      </p>
    </div>
  );
}

/** Signed in, but this account isn't invited yet (private beta). */
export function PrivateBeta({ lang, email, onSignOut }: { lang: UILang; email: string; onSignOut: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-black font-display text-3xl font-bold text-white dark:bg-white dark:text-black">
        Z
      </span>
      <h2 className="mt-6 text-2xl font-bold">{t(lang, "betaTitle")}</h2>
      <p className="mt-2 max-w-sm leading-8 text-neutral-600 dark:text-neutral-400">{t(lang, "betaBody")}</p>
      <p dir="ltr" className="mt-4 rounded-full bg-neutral-100 px-4 py-1.5 text-sm dark:bg-neutral-900">{email}</p>
      <button type="button" onClick={onSignOut} className="mt-6 text-sm font-semibold underline">
        {t(lang, "betaSwitch")}
      </button>
    </div>
  );
}
