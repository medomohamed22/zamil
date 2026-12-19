import type { Metadata } from "next";
import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { dailyLimits } from "@/lib/server/quota";

export const metadata: Metadata = {
  title: "زميل — مساعدك الذكي بالعربي",
  description: "زميل مساعد ذكي بالعربي: يكتب ويبحث في الويب ويرسم الصور ويصنع ملفات PDF وWord وExcel، ويساعدك في المذاكرة والصحة والحياة اليومية.",
};

const FEATURES: { title: string; body: string; icon: IconName }[] = [
  { icon: "chat", title: "يفهمك بلهجتك", body: "اكتب بالمصري أو الخليجي أو الفصحى، ويرد عليك بنفس طريقتك وبإجابات واضحة ومنظمة." },
  { icon: "brush", title: "يرسم ويعدّل الصور", body: "صمّم صورًا وكروت مناسبات بخط عربي سليم، وعدّل جزءًا محددًا من الصورة بالفرشاة." },
  { icon: "file", title: "يصنع الملفات", body: "تقارير PDF، ومستندات Word، وجداول Excel، وعروض تقديمية، جاهزة للتحميل في ثوانٍ." },
  { icon: "search", title: "يبحث في الويب", body: "أخبار وأسعار ومعلومات محدّثة، مع المصادر لتتأكد بنفسك." },
  { icon: "moon", title: "يومك أسهل", body: "مواقيت الصلاة، والطقس، وأسعار العملات، وأهم الأخبار بضغطة واحدة." },
  { icon: "graduation", title: "مذاكرة وصحة", body: "يشرح الدروس خطوة بخطوة ويختبرك، ويقرأ صور التحاليل ويشرحها ببساطة وأمان." },
  { icon: "mic", title: "محادثة صوتية", body: "كلّمه بصوتك ويرد عليك بصوت، وتقدر تترجم الصور والكلام." },
  { icon: "folder", title: "مشاريع وذاكرة", body: "يتذكر ما يهمك، ويحفظ محادثاتك في حسابك لتجدها على كل أجهزتك." },
];

const STEPS = [
  { n: "١", title: "سجّل بحساب جوجل", body: "ضغطة واحدة، بدون كلمات سر." },
  { n: "٢", title: "اكتب طلبك", body: "سؤال، أو صورة، أو ملف تريد عمله." },
  { n: "٣", title: "استلم النتيجة", body: "رد، أو صورة، أو ملف جاهز للتحميل والمشاركة." },
];

const FAQ = [
  { q: "هل زميل مجاني؟", a: "نعم، يمكنك الاستخدام مجانًا بحدود يومية تتجدد كل يوم، ويمكنك الاشتراك في Pro لحدود أعلى." },
  { q: "كيف أدفع وكيف ألغي؟", a: "الدفع بالبطاقة بالدولار عبر Polar، وتلغي الاشتراك في أي وقت من الإعدادات ← إدارة الاشتراك." },
  { q: "هل محادثاتي آمنة؟", a: "محادثاتك مرتبطة بحسابك ولا يراها غيرك، ولا نبيع بياناتك. الصور والملفات المولدة تُحذف تلقائيًا بعد 30 يومًا." },
  { q: "هل يعمل على الموبايل؟", a: "نعم، ويمكنك تثبيته على الشاشة الرئيسية كأنه تطبيق." },
];

export default function LandingPage() {
  return (
    <div dir="rtl" lang="ar" className="min-h-dvh bg-white text-black dark:bg-black dark:text-white">
      <header className="sticky top-0 z-20 border-b border-black/5 bg-white/85 backdrop-blur dark:border-white/10 dark:bg-black/85">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <span className="font-display text-3xl font-semibold">Zamil</span>
          <Link href="/chat" className="rounded-full bg-black px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black">
            افتح زميل
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-14 md:grid-cols-2 md:pt-24">
          <div>
            <p className="inline-block rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold dark:bg-neutral-900">مساعد ذكي بالعربي</p>
            <h1 className="mt-5 text-4xl font-bold leading-[1.35] md:text-6xl md:leading-[1.25]">
              زميلك الذكي
              <br />
              <span className="text-neutral-500">يكتب، يبحث، يرسم، ويصنع ملفاتك.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-9 text-neutral-600 dark:text-neutral-300">
              اسأل أي سؤال، اطلب صورة أو تقرير PDF، اعرف مواقيت الصلاة وأسعار العملات، وذاكر بخطة مرتبة. كل ده في مكان واحد وبلهجتك.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/chat" className="rounded-full bg-black px-7 py-4 text-base font-bold text-white shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:bg-neutral-800 dark:bg-white dark:text-black">
                ابدأ المحادثة مجانًا ←
              </Link>
              <span className="text-sm text-neutral-500">تسجيل بحساب جوجل في ثانية</span>
            </div>
          </div>

          {/* A sample conversation, drawn in HTML. */}
          <div aria-hidden="true" className="relative">
            <div className="absolute -inset-6 -z-10 rounded-[2.5rem] bg-gradient-to-br from-neutral-100 to-white dark:from-neutral-900 dark:to-black" />
            <div className="rounded-3xl border border-black/10 bg-white p-5 shadow-2xl shadow-black/10 dark:border-white/10 dark:bg-neutral-950">
              <div className="flex justify-start">
                <p className="max-w-[80%] rounded-3xl bg-black px-4 py-2.5 text-[15px] text-white dark:bg-white dark:text-black">
                  اعمل لي كارت تهنئة بالعيد باسم عيلة أحمد
                </p>
              </div>
              <div className="mt-4 flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black font-display text-sm font-bold text-white dark:bg-white dark:text-black">Z</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-8">صممت لك الكارت، والخط العربي مكتوب بوضوح.</p>
                  <div className="mt-2 flex aspect-square max-w-64 flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-teal-900 via-teal-800 to-amber-700 text-center text-white">
                    <svg viewBox="0 0 48 48" className="h-14 w-14" aria-hidden="true">
                      <path d="M34 30.5A14 14 0 0 1 17.5 12a14 14 0 1 0 16.5 18.5z" fill="#F5D27A" />
                      <path d="M36 10l1.2 2.8L40 14l-2.8 1.2L36 18l-1.2-2.8L32 14l2.8-1.2z" fill="#FFF6DA" />
                      <circle cx="29" cy="21" r="1.2" fill="#FFF6DA" />
                    </svg>
                    <span className="mt-3 text-3xl font-bold" style={{ fontFamily: "serif" }}>عيد مبارك</span>
                    <span className="mt-1 text-sm opacity-90">كل عام وأنتم بخير · عيلة أحمد</span>
                  </div>
                </div>
              </div>
              <div className="mt-4 flex justify-start">
                <p className="rounded-3xl bg-black px-4 py-2.5 text-[15px] text-white dark:bg-white dark:text-black">ومواقيت الصلاة النهاردة؟</p>
              </div>
              <div className="mt-3 me-11 grid grid-cols-3 gap-2 text-center text-xs">
                {[["الفجر", "05:13"], ["الظهر", "11:52"], ["العصر", "14:39"], ["المغرب", "17:01"], ["العشاء", "18:23"], ["الشروق", "06:46"]].map(([n, v]) => (
                  <span key={n} className="rounded-xl bg-neutral-100 px-2 py-2 dark:bg-neutral-900">
                    <span className="block font-semibold">{n}</span>
                    <span dir="ltr" className="tabular-nums text-neutral-500">{v}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="border-t border-black/5 bg-neutral-50 py-20 dark:border-white/10 dark:bg-neutral-950">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-3xl font-bold md:text-4xl">كل اللي محتاجه في مساعد واحد</h2>
            <p className="mt-3 text-neutral-600 dark:text-neutral-400">مصمم للاستخدام اليومي، بالعربي أولًا.</p>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f) => (
                <li key={f.title} className="rounded-3xl border border-black/5 bg-white p-6 transition hover:-translate-y-1 hover:shadow-xl hover:shadow-black/5 dark:border-white/10 dark:bg-black">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black text-white shadow-lg shadow-black/10 dark:bg-white dark:text-black">
                    <Icon name={f.icon} className="h-6 w-6" />
                  </span>
                  <h3 className="mt-4 text-lg font-bold">{f.title}</h3>
                  <p className="mt-2 text-[15px] leading-8 text-neutral-600 dark:text-neutral-400">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-3xl font-bold md:text-4xl">ابدأ في 3 خطوات</h2>
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="rounded-3xl border border-black/10 p-6 dark:border-white/10">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black text-xl font-bold text-white dark:bg-white dark:text-black">{s.n}</span>
                <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
                <p className="mt-1 text-neutral-600 dark:text-neutral-400">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <Pricing />

        <section className="border-t border-black/5 py-20 dark:border-white/10">
          <div className="mx-auto max-w-3xl px-5">
            <h2 className="text-3xl font-bold">أسئلة شائعة</h2>
            <div className="mt-8 divide-y divide-black/10 dark:divide-white/10">
              {FAQ.map((f) => (
                <details key={f.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-lg font-semibold">
                    {f.q}
                    <span className="text-2xl text-neutral-400 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 leading-8 text-neutral-600 dark:text-neutral-400">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-5 pb-20">
          <div className="mx-auto max-w-6xl rounded-[2.5rem] bg-black px-6 py-16 text-center text-white dark:bg-white dark:text-black">
            <h2 className="text-3xl font-bold md:text-5xl">جاهز تجرب زميل؟</h2>
            <p className="mx-auto mt-4 max-w-xl text-lg opacity-80">ابدأ الآن مجانًا بحساب جوجل.</p>
            <Link href="/chat" className="mt-8 inline-block rounded-full bg-white px-8 py-4 text-base font-bold text-black transition hover:-translate-y-0.5 dark:bg-black dark:text-white">
              ابدأ المحادثة ←
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-black/5 py-8 text-sm text-neutral-500 dark:border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5">
          <span>© 2026 Zamil</span>
          <nav className="flex gap-5">
            <Link href="/privacy" className="hover:text-black dark:hover:text-white">سياسة الخصوصية</Link>
            <Link href="/terms" className="hover:text-black dark:hover:text-white">شروط الاستخدام</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

function Pricing() {
  const l = dailyLimits();
  const price = process.env.NEXT_PUBLIC_ZAMIL_PRO_PRICE?.trim();
  const plans = [
    {
      name: "مجاني",
      price: "0$",
      note: "للأبد",
      items: [`${l.user.message} رسالة يوميًا`, `${l.user.image} صور يوميًا`, "البحث في الويب والملفات", "حفظ المحادثات في حسابك"],
      cta: "ابدأ مجانًا",
      dark: false,
    },
    {
      name: "Pro",
      price: price || "قريبًا",
      note: price ? "شهريًا" : "",
      items: [`${l.pro.message} رسالة يوميًا`, `${l.pro.image} صورة يوميًا`, `${l.pro.video} فيديو يوميًا`, "كل مميزات المجاني"],
      cta: "اشترك من داخل زميل",
      dark: true,
    },
  ];
  return (
    <section className="border-t border-black/5 bg-neutral-50 py-20 dark:border-white/10 dark:bg-neutral-950">
      <div className="mx-auto max-w-4xl px-5">
        <h2 className="text-center text-3xl font-bold md:text-4xl">الأسعار</h2>
        <p className="mt-3 text-center text-neutral-600 dark:text-neutral-400">ابدأ مجانًا، وارقَ حين تحتاج أكثر. الدفع بالبطاقة بالدولار.</p>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {plans.map((p) => (
            <div
              key={p.name}
              className={`flex flex-col rounded-3xl p-7 ${p.dark ? "bg-black text-white dark:bg-white dark:text-black" : "border border-black/10 bg-white dark:border-white/10 dark:bg-black"}`}
            >
              <p className="text-lg font-bold">{p.name}</p>
              <p className="mt-3">
                <span className="text-4xl font-bold">{p.price}</span>
                {p.note && <span className="ms-2 text-sm opacity-70">{p.note}</span>}
              </p>
              <ul className="mt-6 flex-1 space-y-3">
                {p.items.map((it) => (
                  <li key={it} className="flex items-center gap-2 text-[15px]">
                    <Icon name="check" className="h-4 w-4 shrink-0" />
                    {it}
                  </li>
                ))}
              </ul>
              <Link
                href="/chat"
                className={`mt-7 rounded-full px-6 py-3 text-center text-sm font-bold transition hover:-translate-y-0.5 ${
                  p.dark ? "bg-white text-black dark:bg-black dark:text-white" : "bg-black text-white dark:bg-white dark:text-black"
                }`}
              >
                {p.cta}
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
