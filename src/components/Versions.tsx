"use client";

import { useState } from "react";
import type { UILang } from "@/lib/i18n";
import type { Version } from "@/lib/versions";

const S = {
  en: { original: "Original", version: "Version {n}", slide: "Drag to compare with the original", back: "Go back to this one", current: "Latest", list: "Versions" },
  ar: { original: "الأصل", version: "نسخة {n}", slide: "اسحب للمقارنة بالأصل", back: "ارجع لهذه النسخة", current: "الأحدث", list: "النسخ" },
} as const;

/** All versions of a picture on a line, with a before/after slider and a way back. */
export function VersionsView({ versions, start, lang, onBack }: { versions: Version[]; start: string; lang: UILang; onBack: (v: Version) => void }) {
  const s = S[lang];
  const [at, setAt] = useState(() => Math.max(0, versions.findIndex((v) => v.img.id === start)));
  const [cut, setCut] = useState(50);
  const now = versions[at];
  const first = versions[0];
  const name = (i: number) => (versions[i].original || i === 0 ? s.original : s.version.replace("{n}", String(i)));
  return (
    <div className="flex h-full w-full flex-col items-center gap-3 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-14" onClick={(e) => e.stopPropagation()}>
      <div className="flex min-h-0 w-full flex-1 items-center justify-center" dir="ltr">
       <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element -- signed or data URL */}
        <img src={now.img.url} alt={name(at)} className="block max-h-[56dvh] max-w-full rounded-lg" />
        {at > 0 && (
          // eslint-disable-next-line @next/next/no-img-element -- signed or data URL
          <img src={first.img.url} alt={s.original} style={{ clipPath: `inset(0 ${100 - cut}% 0 0)` }} className="absolute inset-0 h-full w-full rounded-lg object-cover" />
        )}
        {at > 0 && <span aria-hidden="true" style={{ left: `${cut}%` }} className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_6px_rgba(0,0,0,.6)]" />}
       </div>
      </div>
      {at > 0 && (
        <label dir="ltr" className="w-full max-w-md">
          <span className="sr-only">{s.slide}</span>
          <input type="range" min={0} max={100} value={cut} onChange={(e) => setCut(Number(e.target.value))} className="h-8 w-full accent-white" />
          <span dir="auto" className="block text-center text-xs text-white/70">{s.slide}</span>
        </label>
      )}
      <div role="list" aria-label={s.list} className="flex max-w-full gap-2 overflow-x-auto px-1" dir={lang === "ar" ? "rtl" : "ltr"}>
        {versions.map((v, i) => (
          <button key={v.img.id} role="listitem" type="button" onClick={() => setAt(i)} aria-current={i === at} className="shrink-0 text-center text-[11px] text-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- signed or data URL */}
            <img src={v.img.url} alt="" className={`h-16 w-16 rounded-xl border-2 object-cover ${i === at ? "border-white" : "border-white/20 opacity-70"}`} />
            {name(i)}
          </button>
        ))}
      </div>
      <button type="button" disabled={at === versions.length - 1} onClick={() => onBack(now)} className="min-h-11 rounded-full bg-white px-6 text-sm font-bold text-black disabled:opacity-40">
        {at === versions.length - 1 ? s.current : s.back}
      </button>
    </div>
  );
}
