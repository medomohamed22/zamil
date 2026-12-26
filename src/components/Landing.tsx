import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { FREE_TRIAL, tierLimits } from "@/lib/server/pi";
import { LandingStart } from "./LandingStart";
import { LangSwitch } from "./LangSwitch";

type Lang = "en" | "ar";

const COPY = {
  en: {
    h1: "Zamil, your smart personal assistant",
    pi: "An app on Pi Network",
    lead: "Ask in your own words. It understands and gets it done.",
    points: [
      ["chat", "Answers, writes and translates"],
      ["file", "Makes PDF, Word, Excel and slides"],
      ["image", "Designs pictures, logos and videos"],
      ["search", "Searches the web and shows its sources"],
      ["clock", "Remembers, reminds and gets tasks done"],
    ],
    sample: { q: "Make a sales report with a chart", a: "Your report is ready.", file: "Sales-report.pdf", meta: "PDF · 2 pages", bars: [["Oct", 58], ["Nov", 74], ["Dec", 96]] },
    privacy: "Privacy",
    terms: "Terms",
    switchTo: "العربية",
    switchHref: "/ar",
  },
  ar: {
    h1: "زميل، مساعدك الشخصي الذكي",
    pi: "تطبيق على شبكة Pi",
    lead: "اطلب اللي محتاجه بكلامك العادي، وهو يفهمك وينفّذه.",
    points: [
      ["chat", "يرد ويكتب ويترجم بلهجتك"],
      ["file", "يعمل ملفات PDF وWord وExcel وعروض"],
      ["image", "يصمّم صور ولوجوهات وفيديوهات"],
      ["search", "يبحث في الإنترنت ويعرض مصادره"],
      ["clock", "يفتكرك، ويذكّرك، وينجز المهام لوحده"],
    ],
    sample: { q: "اعملي تقرير مبيعات فيه رسم بياني", a: "التقرير جاهز.", file: "تقرير-المبيعات.pdf", meta: "PDF · صفحتان", bars: [["أكتوبر", 58], ["نوفمبر", 74], ["ديسمبر", 96]] },
    privacy: "الخصوصية",
    terms: "الشروط",
    switchTo: "English",
    switchHref: "/?lang=en",
  },
} as const;

/**
 * The first page: one screen that never scrolls. What Zamil is in a few words, and one button;
 * the free trial and the passes open in a sheet above it (LandingStart).
 * Short screens drop the least important parts instead of overflowing.
 */
export function Landing({ lang }: { lang: Lang }) {
  const c = COPY[lang];
  const limits = tierLimits();
  return (
    <div
      dir={lang === "ar" ? "rtl" : "ltr"}
      lang={lang}
      className="fixed inset-0 flex flex-col overflow-hidden bg-white pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-black dark:bg-black dark:text-white"
    >
      <header className="mx-auto flex h-14 w-full max-w-6xl shrink-0 items-center justify-between px-5 sm:h-16">
        <span className="font-display text-3xl font-semibold">Zamil</span>
        <LangSwitch to={lang === "ar" ? "en" : "ar"} href={c.switchHref} label={c.switchTo} />
      </header>

      <main className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 items-center gap-16 px-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="mx-auto w-full max-w-md lg:mx-0 lg:max-w-lg">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-black font-display text-3xl font-bold text-white shadow-xl shadow-black/15 lg:[@media(max-height:760px)]:hidden [@media(max-height:640px)]:hidden dark:bg-white dark:text-black">
            Z
          </span>
          <p className="mt-4 inline-flex rounded-full border border-black/15 px-3 py-1 text-xs font-semibold dark:border-white/20 [@media(max-height:560px)]:hidden [@media(max-height:640px)]:mt-0">{c.pi}</p>
          <h1 className={`mt-3 font-bold [@media(max-height:640px)]:mt-0 ${lang === "ar" ? "text-[clamp(1.3rem,6.4vw,1.9rem)] leading-[1.4] lg:text-[2.2rem]" : "text-[clamp(1.6rem,7.5vw,2.1rem)] leading-[1.15] tracking-tight lg:text-[2.75rem]"}`}>{c.h1}</h1>
          <p className="mt-2 text-[15px] leading-7 text-neutral-600 sm:text-base lg:mt-4 lg:text-lg lg:leading-8 dark:text-neutral-300 [@media(max-height:480px)]:hidden">{c.lead}</p>
          <ul className="mt-5 space-y-2.5 sm:space-y-3 lg:mt-7 [@media(max-height:400px)]:hidden [@media(max-height:640px)]:mt-3 [@media(max-height:640px)]:space-y-1.5">
            {c.points.map(([icon, text]) => (
              <li key={text} className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-100 dark:bg-neutral-900 [@media(max-height:560px)]:h-7 [@media(max-height:560px)]:w-7">
                  <Icon name={icon as IconName} className="h-[18px] w-[18px]" />
                </span>
                <span className="text-[15px] font-medium leading-6 lg:text-base">{text}</span>
              </li>
            ))}
          </ul>
          <LandingStart lang={lang} limits={{ weekly: limits.weekly, plus: limits.plus, pro: limits.pro }} trial={{ messages: limits.free.message, chars: FREE_TRIAL.inputChars }} />
        </div>

        {/* A sample answer, for wide screens only. */}
        <div aria-hidden="true" className="relative hidden lg:block [@media(max-height:600px)]:hidden">
          <div className="absolute -inset-6 -z-10 rounded-[2.5rem] bg-neutral-100 dark:bg-neutral-900" />
          <div className="space-y-5 rounded-3xl border border-black/10 bg-white p-6 shadow-2xl shadow-black/10 dark:border-white/10 dark:bg-neutral-950">
            <div className={lang === "ar" ? "flex justify-start" : "flex justify-end"}>
              <p className="rounded-3xl bg-black px-4 py-2.5 text-[15px] text-white dark:bg-white dark:text-black">{c.sample.q}</p>
            </div>
            <div className="flex gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black font-display text-sm font-bold text-white dark:bg-white dark:text-black">Z</span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] leading-8">{c.sample.a}</p>
                <div className="mt-2 overflow-hidden rounded-2xl border border-black/10 dark:border-white/10">
                  <div className="flex h-40 items-end gap-5 px-8 pb-3 pt-6">
                    {c.sample.bars.map(([m, v]) => (
                      <div key={m} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                        <div className="w-full max-w-14 rounded-t-md bg-black dark:bg-white" style={{ height: `${v}%` }} />
                        <span className="text-[11px] text-neutral-500">{m}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-3 border-t border-black/10 px-4 py-3 dark:border-white/10">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black text-white dark:bg-white dark:text-black">
                      <Icon name="file" className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span dir="auto" className="block truncate text-sm font-semibold">{c.sample.file}</span>
                      <span className="block text-xs text-neutral-500">{c.sample.meta}</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="flex h-11 shrink-0 items-center justify-center gap-6 text-xs text-neutral-500 [@media(max-height:480px)]:h-8">
        <Link href="/privacy" className="py-2 hover:text-black dark:hover:text-white">{c.privacy}</Link>
        <Link href="/terms" className="py-2 hover:text-black dark:hover:text-white">{c.terms}</Link>
      </footer>
    </div>
  );
}
