"use client";

import Link from "next/link";
import { saveLang } from "@/lib/client/saveLang";
import { Icon } from "./icons";

/** The language button of the first page: the choice is remembered, here and in the app. */
export function LangSwitch({ to, href, label }: { to: "en" | "ar"; href: string; label: string }) {
  return (
    <Link
      href={href}
      lang={to}
      onClick={() => saveLang(to)}
      className="flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-900"
    >
      <Icon name="globe" className="h-4 w-4" />
      {label}
    </Link>
  );
}
