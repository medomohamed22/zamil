import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { AGENT_LIMITS, type PlanTier } from "@/lib/agentLimits";
import { t } from "@/lib/i18n";
import { tierLimits } from "@/lib/server/pi";

type Lang = "en" | "ar";

const COPY = {
  en: {
    open: "Open Zamil",
    badge: "AI assistant for Pioneers · English & Arabic",
    h1a: "Your AI teammate",
    h1b: "writes, searches, designs and makes your files.",
    lead: "Ask anything, get an image or a PDF report, work with your Gmail and Calendar, check the live Pi price and study with a clear plan — in English or Arabic, signed in with your Pi account.",
    cta: "Try it free →",
    ctaNote: "Sign in with Pi · works in Pi Browser and any browser",
    sample: {
      q1: "Turn our Q4 sales into a short PDF report with a chart",
      step1: "Created a PDF",
      a1: "Your report is ready — a one-page summary with a chart.",
      file: "Q4-report.pdf",
      fileMeta: "PDF · 2 pages",
      bars: [["Oct", 62], ["Nov", 78], ["Dec", 94]],
      preview: "Preview",
      download: "Download",
      q2: "What's on my calendar tomorrow?",
      step2: "Google Calendar · Read events",
      events: [["10:00", "Team meeting", "Video call · 45 min"], ["15:30", "Call with Sara", "Project review"]],
    },
    featuresTitle: "Everything you need in one assistant",
    featuresSub: "Built for everyday use, in English and Arabic.",
    features: [
      ["chat", "Understands you", "Write in English, Arabic or your dialect — Zamil answers the same way, clearly and to the point."],
      ["brush", "Creates and edits images", "Design images and greeting cards with clean Arabic text, and edit any area with a brush."],
      ["file", "Makes and previews files", "PDF reports, Word documents, Excel sheets and slide decks with clean Arabic and English — preview them in the app, change them by asking, and download."],
      ["link", "Works with your apps", "Connect Gmail, Outlook, Google Calendar, Tasks, Drive, Notion, YouTube, LinkedIn, Zoom and more (paid passes). Zamil reads for you and asks your approval in a card before sending or changing anything."],
      ["search", "Searches the web", "News, prices and fresh facts — with sources so you can check."],
      ["globe", "Made for Pioneers", "Live Pi price in any currency, and clear answers about KYC, Mainnet and the Pi Wallet — with safety tips against scams."],
      ["moon", "Daily life, easier", "Weather, currency rates, today's news and more — just ask."],
      ["graduation", "Study and health", "Step-by-step lessons and quizzes, and plain-language explanations of lab results."],
      ["mic", "Voice conversation", "Talk to Zamil and hear the answer; translate photos and speech."],
      ["brain", "Smart memory and projects", "Remembers your name, work and the style you like by itself; each project keeps its own memory and files. Everything stays in your Pi account."],
      ["book", "Answers from long files", "Attach a long PDF or document and ask — Zamil reads the parts that answer your question."],
    ] as [IconName, string, string][],
    stepsTitle: "Start in 3 steps",
    steps: [
      ["Open Zamil", "In the Pi Browser, or any browser."],
      ["Sign in with Pi", "One tap — no passwords, no email."],
      ["Ask for anything", "Get an answer, an image or a file to download and share."],
    ],
    plansTitle: "Plans, paid in Pi",
    plansSub: "Try Zamil free, then pick a pass. Passes are paid in Pi at the live market rate, locked for 10 minutes when you buy.",
    plan: { free: "Free trial", weekly: "Weekly", plus: "Plus", pro: "Pro", forever: "one time", d7: "7 days", d30: "30 days" },
    trial: ["short trial messages", "Short messages and answers", "No images, web search or apps"],
    perDay: { msg: "messages a day", img: "images a day", search: "web searches a day", deep: "deep answers a day (strongest model)", smart: "expert answers a day", app: "app actions a day (Gmail, Calendar…)" },
    video: "Video generation — coming soon",
    faqTitle: "Questions",
    faq: [
      ["Is Zamil free?", "You can try it free: every new account gets a few short trial messages. After that, Weekly, Plus and Pro passes unlock everything — images, web search, files, apps — and are paid once in Pi."],
      ["How do I pay?", "In the Pi Browser, open Settings → Plans and pay from your Pi wallet. The price in Pi follows the live market rate."],
      ["Can I use it outside the Pi Browser?", "Yes — sign in with Pi from any browser and chat. Buying a pass needs the Pi Browser."],
      ["Are my chats private?", "Your chats are tied to your Pi account and nobody else can see them. We don't sell data. Generated images and files are deleted after 30 days."],
      ["What are connected apps?", "On a paid pass you can connect Gmail, Outlook, Google Calendar, Google Tasks, Todoist, Drive, Sheets, Docs, Notion, GitHub, Slack, YouTube, LinkedIn or Zoom in Settings → Apps. Zamil reads when you ask, and anything that sends or changes something waits for your Approve in a card. Disconnect any time."],
      ["Does Zamil make videos?", "Not yet — video generation is coming soon."],
    ],
    finalTitle: "Ready to try Zamil?",
    finalSub: "Free to start with your Pi account.",
    finalCta: "Start chatting →",
    privacy: "Privacy",
    terms: "Terms",
    switchTo: "العربية",
    switchHref: "/ar",
  },
  ar: {
    open: "افتح زميل",
    badge: "مساعد ذكي لرواد Pi · عربي وإنجليزي",
    h1a: "زميلك الذكي",
    h1b: "يكتب، يبحث، يرسم، ويصنع ملفاتك.",
    lead: "اسأل أي سؤال، اطلب صورة أو تقرير PDF، اشتغل على إيميلك وتقويمك، اعرف سعر Pi لحظيًا، وذاكر بخطة مرتبة. كل ده بالعربي أو الإنجليزي، وبحسابك في Pi.",
    cta: "جرّب مجانًا ←",
    ctaNote: "تسجيل الدخول بحساب Pi · يعمل في متصفح Pi وأي متصفح",
    sample: {
      q1: "حوّل مبيعات الربع الأخير لتقرير PDF قصير فيه رسم بياني",
      step1: "إنشاء ملف PDF",
      a1: "التقرير جاهز — ملخص في صفحة واحدة مع رسم بياني.",
      file: "تقرير-المبيعات.pdf",
      fileMeta: "PDF · صفحتين",
      bars: [["أكتوبر", 62], ["نوفمبر", 78], ["ديسمبر", 94]],
      preview: "معاينة",
      download: "تنزيل",
      q2: "إيه مواعيدي بكرة؟",
      step2: "تقويم جوجل · قراءة الأحداث",
      events: [["10:00", "اجتماع الفريق", "مكالمة فيديو · 45 دقيقة"], ["15:30", "مكالمة مع سارة", "مراجعة المشروع"]],
    },
    featuresTitle: "كل اللي محتاجه في مساعد واحد",
    featuresSub: "مصمم للاستخدام اليومي، بالعربي والإنجليزي.",
    features: [
      ["chat", "يفهمك بلهجتك", "اكتب بالمصري أو الخليجي أو الفصحى أو الإنجليزي، ويرد عليك بنفس طريقتك وبإجابات واضحة."],
      ["brush", "يرسم ويعدّل الصور", "صمّم صورًا وكروت مناسبات بخط عربي سليم، وعدّل جزءًا محددًا من الصورة بالفرشاة."],
      ["file", "يصنع الملفات ويعرضها", "تقارير PDF، ومستندات Word، وجداول Excel، وعروض تقديمية بخط عربي وإنجليزي مرتب — تعاينها داخل التطبيق، وتعدّلها بطلب، وتنزّلها."],
      ["link", "يشتغل على تطبيقاتك", "وصّل Gmail وOutlook وتقويم جوجل ومهامك ودرايف وNotion ويوتيوب وLinkedIn وZoom وغيرها (في الباقات المدفوعة). زميل يقرأ لك، ويطلب موافقتك في بطاقة قبل ما يبعت أو يغيّر أي حاجة."],
      ["search", "يبحث في الويب", "أخبار وأسعار ومعلومات محدّثة، مع المصادر لتتأكد بنفسك."],
      ["globe", "معمول لرواد Pi", "سعر Pi لحظيًا بأي عملة، وإجابات واضحة عن KYC والـ Mainnet ومحفظة Pi، مع نصائح أمان ضد النصب."],
      ["moon", "يومك أسهل", "الطقس، وأسعار العملات، وأهم الأخبار وغيرها — اسأل بس."],
      ["graduation", "مذاكرة وصحة", "يشرح الدروس خطوة بخطوة ويختبرك، ويقرأ صور التحاليل ويشرحها ببساطة وأمان."],
      ["mic", "محادثة صوتية", "كلّمه بصوتك ويرد عليك بصوت، وتقدر تترجم الصور والكلام."],
      ["brain", "ذاكرة ذكية ومشاريع", "يتذكر اسمك وشغلك والأسلوب اللي بتحبه لوحده، وكل مشروع له ذاكرته وملفاته. كله محفوظ في حسابك على Pi."],
      ["book", "إجابات من الملفات الطويلة", "ارفع PDF أو مستند طويل واسأل — زميل يقرأ الأجزاء اللي فيها إجابة سؤالك."],
    ] as [IconName, string, string][],
    stepsTitle: "ابدأ في 3 خطوات",
    steps: [
      ["افتح زميل", "في متصفح Pi، أو أي متصفح."],
      ["سجّل بحساب Pi", "ضغطة واحدة، بدون كلمات سر ولا إيميل."],
      ["اطلب أي شيء", "رد، أو صورة، أو ملف جاهز للتحميل والمشاركة."],
    ],
    plansTitle: "الباقات، والدفع بعملة Pi",
    plansSub: "جرّب زميل مجانًا، وبعدها اختار باقة. الباقات تُدفع بـ Pi بسعر السوق الحالي، ويُثبَّت السعر 10 دقائق عند الشراء.",
    plan: { free: "تجربة مجانية", weekly: "أسبوعي", plus: "بلس", pro: "برو", forever: "مرة واحدة", d7: "7 أيام", d30: "30 يومًا" },
    trial: ["رسائل تجربة قصيرة", "رسائل وردود قصيرة", "بدون صور أو بحث أو تطبيقات"],
    perDay: { msg: "رسالة يوميًا", img: "صور يوميًا", search: "بحث في الويب يوميًا", deep: "ردود عميقة يوميًا (أقوى نموذج)", smart: "ردود الخبير يوميًا", app: "عملية على تطبيقاتك يوميًا (Gmail، التقويم…)" },
    video: "إنشاء الفيديو — قريبًا",
    faqTitle: "أسئلة شائعة",
    faq: [
      ["هل زميل مجاني؟", "تقدر تجربه مجانًا: كل حساب جديد له رسائل تجربة قصيرة. بعدها الباقات الأسبوعية وبلس وبرو بتفتح كل حاجة — الصور والبحث والملفات والتطبيقات — وتُدفع مرة واحدة بـ Pi."],
      ["كيف أدفع؟", "في متصفح Pi افتح الإعدادات ← الباقات وادفع من محفظة Pi. سعر الباقة بالـ Pi يتبع سعر السوق الحالي."],
      ["هل يعمل خارج متصفح Pi؟", "نعم، سجّل الدخول بحساب Pi من أي متصفح وتحدث مع زميل. شراء الباقات فقط يحتاج متصفح Pi."],
      ["هل محادثاتي آمنة؟", "محادثاتك مرتبطة بحسابك في Pi ولا يراها غيرك، ولا نبيع بياناتك. الصور والملفات المولدة تُحذف بعد 30 يومًا."],
      ["إيه هي التطبيقات المتصلة؟", "في الباقات المدفوعة تقدر توصّل Gmail وOutlook وتقويم جوجل ومهام جوجل وTodoist ودرايف وشيتس ومستندات جوجل وNotion وGitHub وSlack ويوتيوب وLinkedIn وZoom من الإعدادات ← التطبيقات. زميل يقرأ لما تطلب، وأي حاجة بتبعت أو بتغيّر بتستنى موافقتك في بطاقة. وتقدر تفصلها في أي وقت."],
      ["هل زميل بيعمل فيديو؟", "لسه — إنشاء الفيديو قريبًا."],
    ],
    finalTitle: "جاهز تجرب زميل؟",
    finalSub: "ابدأ مجانًا بحسابك في Pi.",
    finalCta: "ابدأ المحادثة ←",
    privacy: "الخصوصية",
    terms: "الشروط",
    switchTo: "English",
    switchHref: "/",
  },
} as const;

export function Landing({ lang }: { lang: Lang }) {
  const c = COPY[lang];
  const L = tierLimits();
  const plans = [
    { key: "free", name: c.plan.free, period: c.plan.forever, lim: L.free, video: false },
    { key: "weekly", name: c.plan.weekly, period: c.plan.d7, lim: L.weekly, video: false },
    { key: "plus", name: c.plan.plus, period: c.plan.d30, lim: L.plus, video: false },
    { key: "pro", name: c.plan.pro, period: c.plan.d30, lim: L.pro, video: true },
  ];
  // User bubbles sit on the right in both languages, like the app.
  const userRow = lang === "ar" ? "flex justify-start" : "flex justify-end";
  const userBubble = "max-w-[80%] rounded-3xl bg-black px-4 py-2.5 text-[15px] text-white dark:bg-white dark:text-black";
  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="min-h-dvh bg-white text-black dark:bg-black dark:text-white">
      <header className="sticky top-0 z-20 border-b border-black/5 bg-white/85 backdrop-blur dark:border-white/10 dark:bg-black/85">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5">
          <span className="font-display text-3xl font-semibold">Zamil</span>
          <div className="flex items-center gap-2">
            <Link href={c.switchHref} className="rounded-full px-3 py-2 text-sm font-semibold text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-900">
              {c.switchTo}
            </Link>
            <Link href="/chat" className="rounded-full bg-black px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black">
              {c.open}
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-14 md:grid-cols-2 md:pt-24 [&>*]:min-w-0">
          <div>
            <p className="inline-block rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold dark:bg-neutral-900">{c.badge}</p>
            <h1 className={`mt-5 text-4xl font-bold md:text-6xl ${lang === "ar" ? "leading-[1.35] md:leading-[1.25]" : "leading-[1.1] tracking-tight"}`}>
              {c.h1a}
              <br />
              <span className="text-neutral-500">{c.h1b}</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-neutral-600 dark:text-neutral-300">{c.lead}</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/chat" className="rounded-full bg-black px-7 py-4 text-base font-bold text-white shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:bg-neutral-800 dark:bg-white dark:text-black">
                {c.cta}
              </Link>
              <span className="text-sm text-neutral-500">{c.ctaNote}</span>
            </div>
          </div>

          {/* A sample conversation, drawn in HTML. */}
          <div aria-hidden="true" className="relative min-w-0">
            <div className="absolute -inset-3 -z-10 rounded-[2.5rem] bg-gradient-to-br from-neutral-100 via-white sm:-inset-6 to-neutral-100 dark:from-neutral-900 dark:via-black dark:to-neutral-900" />
            <div className="space-y-4 rounded-3xl border border-black/10 bg-white p-5 shadow-2xl shadow-black/10 dark:border-white/10 dark:bg-neutral-950">
              <div className={userRow}>
                <p className={userBubble}>{c.sample.q1}</p>
              </div>
              <div className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black font-display text-sm font-bold text-white dark:bg-white dark:text-black">Z</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
                    <Icon name="check" className="h-3.5 w-3.5" />
                    {c.sample.step1}
                  </p>
                  <p className="mt-1 text-[15px] leading-7">{c.sample.a1}</p>
                  {/* File card with a small chart preview */}
                  <div className="mt-2.5 overflow-hidden rounded-2xl border border-black/10 dark:border-white/10">
                    <div className="flex h-28 items-end gap-3 bg-gradient-to-b from-neutral-50 to-white px-5 pb-3 pt-4 dark:from-neutral-900 dark:to-neutral-950">
                      {c.sample.bars.map(([m, v]) => (
                        <div key={m} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                          <div className="w-full max-w-10 rounded-t-md bg-black dark:bg-white" style={{ height: `${v}%` }} />
                          <span className="text-[10px] text-neutral-500">{m}</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-black/10 px-3 py-2.5 dark:border-white/10">
                      <span className="flex min-w-[9rem] flex-1 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black text-white dark:bg-white dark:text-black">
                          <Icon name="file" className="h-4 w-4" />
                        </span>
                        <span className="min-w-0">
                          <span dir="auto" className="block truncate text-sm font-semibold">{c.sample.file}</span>
                          <span className="block whitespace-nowrap text-xs text-neutral-500">{c.sample.fileMeta}</span>
                        </span>
                      </span>
                      <span className="ms-auto flex shrink-0 gap-1.5">
                        <span className="rounded-full border border-black/15 px-2.5 py-1 text-[11px] font-semibold dark:border-white/20">{c.sample.preview}</span>
                        <span className="rounded-full bg-black px-2.5 py-1 text-[11px] font-semibold text-white dark:bg-white dark:text-black">{c.sample.download}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>
              <div className={userRow}>
                <p className={userBubble}>{c.sample.q2}</p>
              </div>
              <div className="flex gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black font-display text-sm font-bold text-white dark:bg-white dark:text-black">Z</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
                    <Icon name="link" className="h-3.5 w-3.5" />
                    {c.sample.step2}
                  </p>
                  <ul className="mt-2 space-y-2">
                    {c.sample.events.map(([time, title, sub]) => (
                      <li key={time} className="flex items-center gap-3 rounded-2xl bg-neutral-100 px-3 py-2.5 dark:bg-neutral-900">
                        <span dir="ltr" className="w-12 shrink-0 text-sm font-bold tabular-nums">{time}</span>
                        <span className="h-8 w-1 shrink-0 rounded-full bg-black dark:bg-white" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{title}</span>
                          <span className="block truncate text-xs text-neutral-500">{sub}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="border-t border-black/5 bg-neutral-50 py-20 dark:border-white/10 dark:bg-neutral-950">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-3xl font-bold md:text-4xl">{c.featuresTitle}</h2>
            <p className="mt-3 text-neutral-600 dark:text-neutral-400">{c.featuresSub}</p>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {c.features.map(([icon, title, body]) => (
                <li key={title} className="rounded-3xl border border-black/5 bg-white p-6 transition hover:-translate-y-1 hover:shadow-xl hover:shadow-black/5 dark:border-white/10 dark:bg-black">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-black text-white shadow-lg shadow-black/10 dark:bg-white dark:text-black">
                    <Icon name={icon} className="h-6 w-6" />
                  </span>
                  <h3 className="mt-4 text-lg font-bold">{title}</h3>
                  <p className="mt-2 text-[15px] leading-7 text-neutral-600 dark:text-neutral-400">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-3xl font-bold md:text-4xl">{c.stepsTitle}</h2>
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {c.steps.map(([title, body], i) => (
              <li key={title} className="rounded-3xl border border-black/10 p-6 dark:border-white/10">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black text-xl font-bold text-white dark:bg-white dark:text-black">{i + 1}</span>
                <h3 className="mt-4 text-lg font-bold">{title}</h3>
                <p className="mt-1 text-neutral-600 dark:text-neutral-400">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-t border-black/5 bg-neutral-50 py-20 dark:border-white/10 dark:bg-neutral-950">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-3xl font-bold md:text-4xl">{c.plansTitle}</h2>
            <p className="mt-3 max-w-2xl text-neutral-600 dark:text-neutral-400">{c.plansSub}</p>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {plans.map((p) => (
                <div
                  key={p.key}
                  className={`flex flex-col rounded-3xl p-6 ${p.key === "pro" ? "bg-black text-white dark:bg-white dark:text-black" : "border border-black/10 bg-white dark:border-white/10 dark:bg-black"}`}
                >
                  <p className="text-lg font-bold">{p.name}</p>
                  <p className="mt-1 text-sm opacity-70">{p.period}</p>
                  <ul className="mt-5 flex-1 space-y-2.5 text-[15px]">
                    {p.key === "free" ? (
                      <>
                        <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{p.lim.message} {c.trial[0]}</li>
                        <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{c.trial[1]}</li>
                        <li className="flex items-center gap-2 opacity-60"><Icon name="close" className="h-4 w-4 shrink-0" />{c.trial[2]}</li>
                      </>
                    ) : (
                      <>
                        <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{p.lim.message} {c.perDay.msg}</li>
                        <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{p.lim.image} {c.perDay.img}</li>
                      </>
                    )}
                    {p.lim.search > 0 && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{p.lim.search} {c.perDay.search}</li>}
                    {p.lim.deep > 0 && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{p.lim.deep} {c.perDay.deep}</li>}
                    {p.lim.smart > 0 && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{p.lim.smart} {c.perDay.smart}</li>}
                    {AGENT_LIMITS[p.key as PlanTier].tasks && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{t(lang, "featAgent").replace("{s}", String(AGENT_LIMITS[p.key as PlanTier].schedules)).replace("{r}", String(AGENT_LIMITS[p.key as PlanTier].reminders))}</li>}
                    {AGENT_LIMITS[p.key as PlanTier].tasks && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{t(lang, "featStudio").replace("{a}", String(AGENT_LIMITS[p.key as PlanTier].assistants)).replace("{f}", String(AGENT_LIMITS[p.key as PlanTier].files))}</li>}
                    {AGENT_LIMITS[p.key as PlanTier].tasks && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{t(lang, "featSpace").replace("{r}", AGENT_LIMITS[p.key as PlanTier].records.toLocaleString("en-US")).replace("{c}", AGENT_LIMITS[p.key as PlanTier].cards.toLocaleString("en-US")).replace("{p}", String(AGENT_LIMITS[p.key as PlanTier].pages))}</li>}
                    {AGENT_LIMITS[p.key as PlanTier].research && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{t(lang, "featResearch")}</li>}
                    {p.lim.app > 0 && <li className="flex items-center gap-2"><Icon name="check" className="h-4 w-4 shrink-0" />{p.lim.app} {c.perDay.app}</li>}
                    {p.video && <li className="flex items-center gap-2 opacity-70"><Icon name="video" className="h-4 w-4 shrink-0" />{c.video}</li>}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-20">
          <div className="mx-auto max-w-3xl px-5">
            <h2 className="text-3xl font-bold">{c.faqTitle}</h2>
            <div className="mt-8 divide-y divide-black/10 dark:divide-white/10">
              {c.faq.map(([q, a]) => (
                <details key={q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                    {q}
                    <span className="text-2xl text-neutral-400 transition group-open:rotate-45">+</span>
                  </summary>
                  <p className="mt-3 leading-8 text-neutral-600 dark:text-neutral-400">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-5 pb-20">
          <div className="mx-auto max-w-6xl rounded-[2.5rem] bg-black px-6 py-16 text-center text-white dark:bg-white dark:text-black">
            <h2 className="text-3xl font-bold md:text-5xl">{c.finalTitle}</h2>
            <p className="mx-auto mt-4 max-w-xl text-lg opacity-80">{c.finalSub}</p>
            <Link href="/chat" className="mt-8 inline-block rounded-full bg-white px-8 py-4 text-base font-bold text-black transition hover:-translate-y-0.5 dark:bg-black dark:text-white">
              {c.finalCta}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-black/5 py-8 text-sm text-neutral-500 dark:border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5">
          <span>© 2026 Zamil</span>
          <nav className="flex gap-5">
            <Link href="/app" className="font-semibold hover:text-black dark:hover:text-white">Android</Link>
            <Link href="/privacy" className="hover:text-black dark:hover:text-white">{c.privacy}</Link>
            <Link href="/terms" className="hover:text-black dark:hover:text-white">{c.terms}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
