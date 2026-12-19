"use client";

import Link from "next/link";
import { t, type UILang } from "@/lib/i18n";
import { PiSignInButton } from "./PiSignInButton";

/** Shown instead of the chat until the user signs in with Pi. */
export function SignInGate({
  lang,
  onSignIn,
  busy,
  error,
  inPi,
}: {
  lang: UILang;
  onSignIn: () => void;
  busy: boolean;
  error: string;
  inPi: boolean;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-black font-display text-3xl font-bold text-white dark:bg-white dark:text-black">
        Z
      </span>
      <h2 className="mt-6 text-2xl font-bold">{t(lang, "gateTitle")}</h2>
      <p className="mt-2 max-w-sm leading-8 text-neutral-600 dark:text-neutral-400">{t(lang, "gateBody")}</p>
      <div className="mt-6 w-full max-w-xs">
        <PiSignInButton lang={lang} onClick={onSignIn} busy={busy} />
      </div>
      {error && <p className="mt-3 max-w-xs text-xs text-red-600">{t(lang, error === "not_configured" ? "piSignInSoon" : "signInFailed")}</p>}
      {!inPi && <p className="mt-4 max-w-xs text-xs leading-6 text-neutral-500">{t(lang, "gateOutsidePi")}</p>}
      <p className="mt-6 text-xs text-neutral-500">
        {t(lang, "gateAgree")}{" "}
        <Link href="/terms" className="underline">{t(lang, "termsOfService")}</Link>
        {" · "}
        <Link href="/privacy" className="underline">{t(lang, "privacyPolicy")}</Link>
      </p>
    </div>
  );
}
