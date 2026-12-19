"use client";

import { useState } from "react";
import { t, type UILang } from "@/lib/i18n";
import { Icon, type IconName } from "./icons";

/** "Today" strip on the start screen: Gregorian + Hijri date and one-tap daily questions. */
export function TodayCard({ lang, onAsk }: { lang: UILang; onAsk: (text: string) => void }) {
  const [now] = useState(() => new Date());
  const loc = lang === "ar" ? "ar-EG" : "en-GB";
  const greg = new Intl.DateTimeFormat(loc, { weekday: "long", day: "numeric", month: "long" }).format(now);
  let hijri = "";
  try {
    hijri = new Intl.DateTimeFormat(`${loc}-u-ca-islamic-umalqura`, { day: "numeric", month: "long", year: "numeric" }).format(now);
  } catch {
    hijri = "";
  }
  const chips: [IconName, string, string][] = [
    ["clock", t(lang, "todayPrayer"), t(lang, "todayPrayerAsk")],
    ["sun", t(lang, "todayWeather"), t(lang, "todayWeatherAsk")],
    ["globe", t(lang, "todayNews"), t(lang, "todayNewsAsk")],
  ];
  return (
    <div className="mt-6 w-full max-w-2xl rounded-2xl border border-black/10 px-4 py-3 text-start dark:border-white/10">
      <p className="text-sm font-semibold">
        {greg}
        {hijri && <span className="font-normal text-neutral-500 dark:text-neutral-400"> · {hijri}</span>}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {chips.map(([icon, label, ask]) => (
          <button
            key={label}
            type="button"
            onClick={() => onAsk(ask)}
            className="flex min-h-9 items-center gap-1.5 rounded-full bg-neutral-100 px-3 text-[13px] font-medium transition hover:bg-neutral-200 dark:bg-neutral-900 dark:hover:bg-neutral-800"
          >
            <Icon name={icon} className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
