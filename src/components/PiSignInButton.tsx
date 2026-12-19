"use client";

import { t, type UILang } from "@/lib/i18n";

/** "Sign in with Pi" — Pi Browser authenticates in place; other browsers use Pi Sign-in. */
export function PiSignInButton({
  lang,
  onClick,
  busy = false,
  className = "",
}: {
  lang: UILang;
  onClick: () => void;
  busy?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={`flex min-h-11 w-full items-center justify-center gap-2.5 rounded-full bg-black px-5 text-sm font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-neutral-200 ${className}`}
    >
      <span aria-hidden="true" className="font-serif text-lg leading-none">π</span>
      {busy ? t(lang, "signingIn") : t(lang, "signInPi")}
    </button>
  );
}
