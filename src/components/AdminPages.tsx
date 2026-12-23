"use client";

import { useCallback, useEffect, useState } from "react";
import { piAuthHeader } from "@/lib/client/pi";
import type { UILang } from "@/lib/i18n";

interface Reported {
  id: string;
  title: string;
  reports: number;
  hidden: boolean;
  views: number;
  reasons: string[];
}
const L = {
  en: { title: "Reported pages", open: "Open", hide: "Hide", show: "Allow again", hidden: "Hidden", info: "{r} reports · {v} views" },
  ar: { title: "صفحات اتبلّغ عنها", open: "فتح", hide: "إخفاء", show: "السماح بيها تاني", hidden: "مخفية", info: "بلاغات: {r} · مشاهدات: {v}" },
} as const;

/** Published pages someone reported (three different people hide a page by themselves). */
export function AdminPages({ lang }: { lang: UILang }) {
  const s = L[lang];
  const [pages, setPages] = useState<Reported[]>([]);
  const call = useCallback(async (body: Record<string, unknown> = {}) => {
    const res = await fetch("/api/admin/pages", { method: "POST", headers: { "Content-Type": "application/json", ...piAuthHeader() }, body: JSON.stringify(body) }).catch(() => null);
    if (res?.ok) setPages(((await res.json()) as { pages: Reported[] }).pages);
  }, []);
  useEffect(() => {
    // First load.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void call();
  }, [call]);
  if (!pages.length) return null;
  const btn = "min-h-9 rounded-full border border-black/15 px-3.5 text-xs font-semibold dark:border-white/20";
  return (
    <section className="mt-3 rounded-2xl border border-red-300 bg-white p-4 dark:border-red-900 dark:bg-neutral-950">
      <h2 className="text-sm font-bold">{s.title}</h2>
      <ul className="mt-3 space-y-3">
        {pages.map((p) => (
          <li key={p.id} className="text-sm">
            <p dir="auto" className="text-start font-semibold">{p.title} {p.hidden && <span className="text-xs text-red-600 dark:text-red-400">({s.hidden})</span>}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{s.info.replace("{r}", String(p.reports)).replace("{v}", String(p.views))}</p>
            {p.reasons.length > 0 && <p dir="auto" className="mt-1 text-start text-xs">{p.reasons.slice(0, 5).join(" — ")}</p>}
            <div className="mt-2 flex gap-2">
              {!p.hidden && <a href={`/p/${p.id}`} target="_blank" rel="noreferrer" className={`${btn} inline-flex items-center`}>{s.open}</a>}
              <button type="button" className={btn} onClick={() => void call({ id: p.id, hidden: !p.hidden })}>{p.hidden ? s.show : s.hide}</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
