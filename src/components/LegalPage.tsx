import Link from "next/link";
import { isBeta } from "@/lib/edition";

export interface LegalSection {
  title: string;
  body: string[];
}

/** Simple static legal page (Arabic first, English below). */
export function LegalPage({
  title,
  updated,
  ar,
  en,
}: {
  title: { ar: string; en: string };
  updated: string;
  ar: LegalSection[];
  en: LegalSection[];
}) {
  const block = (sections: LegalSection[], dir: "rtl" | "ltr") => (
    <div dir={dir} className="space-y-6">
      {sections.map((s) => (
        <section key={s.title}>
          <h2 className="text-lg font-bold">{s.title}</h2>
          {s.body.map((p, i) => (
            <p key={i} className="mt-2 text-[15px] leading-8 text-neutral-700 dark:text-neutral-300">
              {p}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
  return (
    <div className="min-h-dvh bg-white dark:bg-black">
      <header className="flex h-14 items-center justify-between border-b border-black/10 px-4 dark:border-white/10">
        <Link href="/" className="font-display text-2xl font-semibold">
          Zamil
        </Link>
        <nav className="flex gap-4 text-sm font-semibold">
          <Link href="/privacy">Privacy</Link>
          {!isBeta() && <Link href="/terms">Terms</Link>}
        </nav>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-8">
        <h1 dir="ltr" className="text-2xl font-bold">{title.en}</h1>
        <p className="mt-1 text-sm text-neutral-500">Last updated: {updated}</p>
        <div className="mt-8">{block(en, "ltr")}</div>
        <hr className="my-12 border-black/10 dark:border-white/10" />
        <h1 dir="rtl" className="text-2xl font-bold">{title.ar}</h1>
        <div className="mt-6">{block(ar, "rtl")}</div>
      </main>
    </div>
  );
}
