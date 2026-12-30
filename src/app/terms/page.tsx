import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isBeta } from "@/lib/edition";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of Service — Zamil", description: "Terms of Zamil, an AI assistant app on Pi Network" };

export default function TermsPage() {
  if (isBeta()) redirect("/privacy");
  return (
    <LegalPage
      title={{ ar: "شروط الاستخدام", en: "Terms of Service" }}
      updated="December 26, 2026"
      en={[
        { title: "Acceptance", body: ["By using Zamil you agree to these terms, the Privacy Policy and the Pi Network terms that apply to your Pi account."] },
        {
          title: "Zamil on Pi Network",
          body: [
            "Zamil is an app for Pi Network. You need a Pi account to use it: signing in with Pi is the only way in, and it works inside the Pi Browser.",
            "Everything sold in Zamil is paid in Pi only, from your Pi Wallet, on the Pi Mainnet. We accept no cards, bank transfers or other cryptocurrencies, and we never exchange Pi for money or other tokens.",
            "Zamil is an independent app, not made, operated or endorsed by the Pi Core Team. Pi, Pi Network and the Pi logo are trademarks of the Pi Community Company.",
          ],
        },
        {
          title: "The service",
          body: [
            "Zamil is an AI assistant and can make mistakes; check important information.",
            "Health, legal and financial information is general and not a substitute for a professional. In an emergency, call your local emergency number.",
            "Information about Pi Network and the live Pi price is for convenience, not financial advice. Never share your wallet passphrase with anyone, including Zamil.",
            "Videos are motion graphics and edits of your own clips, made on your device. Zamil doesn't generate filmed footage of people or places.",
          ],
        },
        {
          title: "Plans and payments in Pi",
          body: [
            "Every new account gets a one-time free trial of a few short messages (no images, web search or connected apps). Weekly, Plus and Pro passes and the image pack raise them for a fixed time (7 or 30 days), and message packs add chat messages used after the daily limit, with or without a pass, for 30 days from purchase. All are paid once in Pi through the Pi Wallet — they don't renew automatically. Connected apps are included only in paid passes, with a daily number of app actions.",
            "The price in Pi is calculated from the live market rate when you start a purchase and is locked for 10 minutes. The amount shown in your Pi Wallet is the amount you pay.",
            "Each pass has daily limits, shown before you buy. Very long chats and very large files cost far more to answer, so each pass and message pack also has a fair-use ceiling: at it replies pause until earlier days drop out of the 7- or 30-day window. We may change prices and limits for new purchases.",
            "Background tasks, scheduled tasks and deep research use several of the day's messages each (shown before you start). They run without you, so check their results; a task that finds too few messages left doesn't run. Schedules stop working when the pass ends.",
            "A pass starts when the payment is confirmed on the Pi blockchain. Buying the same pass again extends it; a higher pass starts immediately.",
            "Blockchain payments can't be reversed. If a payment is interrupted, open Zamil again in the Pi Browser: it is completed or cancelled when you sign in.",
          ],
        },
        {
          title: "Connected apps",
          body: [
            "Connecting Gmail or any other app is optional. Zamil works without it, and nothing is connected unless you choose to in Settings → Apps. Connecting opens that service's own sign-in page once.",
            "When you connect an app (for example Gmail or Google Calendar), you allow Zamil to use it on your behalf when you ask. Actions that send, create, change or delete something run only after you tap Approve, so check the card before approving — you are responsible for what you approve.",
            "Connected services have their own terms. You can disconnect them at any time in Settings → Apps.",
          ],
        },
        {
          title: "Acceptable use",
          body: [
            "Don't use Zamil for anything illegal, to harm others, to impersonate real people, to create abusive or misleading content, or to attack or overload the service. We may suspend accounts that do.",
          ],
        },
        { title: "Content", body: ["What you write and what Zamil makes for you are yours; you are responsible for how you use them. Generated images and files are kept for 30 days only. You are responsible for pages you publish on a public link; we may hide a page that is reported or breaks these terms."] },
        { title: "Availability", body: ["The service is provided as is and may sometimes be unavailable. We may change these terms; continuing to use Zamil means you accept the changes."] },
      ]}
      ar={[
        { title: "قبول الشروط", body: ["باستخدامك زميل فأنت توافق على هذه الشروط وسياسة الخصوصية وشروط شبكة Pi الخاصة بحسابك."] },
        {
          title: "زميل على شبكة Pi",
          body: [
            "زميل تطبيق مخصص لشبكة Pi. تحتاج إلى حساب Pi لاستخدامه، فالدخول بحساب Pi هو الطريقة الوحيدة، ويعمل داخل متصفح Pi.",
            "كل ما يُباع في زميل يُدفع بعملة Pi فقط، من محفظة Pi الخاصة بك، على شبكة Pi الرئيسية (Mainnet). لا نقبل البطاقات أو التحويلات البنكية أو العملات الرقمية الأخرى، ولا نستبدل Pi بأموال أو عملات أخرى.",
            "زميل تطبيق مستقل، لم يصنعه فريق Pi الأساسي ولا يديره ولا يتبناه. Pi وPi Network وشعار Pi علامات تجارية لشركة Pi Community Company.",
          ],
        },
        {
          title: "طبيعة الخدمة",
          body: [
            "زميل مساعد بالذكاء الاصطناعي وقد يخطئ، فراجع المعلومات المهمة.",
            "المعلومات الصحية والقانونية والمالية عامة ولا تغني عن المختص. في الطوارئ اتصل برقم الطوارئ المحلي.",
            "المعلومات عن شبكة Pi وسعر Pi اللحظي للتسهيل فقط وليست نصيحة مالية. لا تشارك كلمات محفظتك مع أي أحد، بما في ذلك زميل.",
            "الفيديوهات موشن جرافيك ومونتاج لمقاطعك، وتُصنع على جهازك. لا يولّد زميل مشاهد مصورة لأشخاص أو أماكن.",
          ],
        },
        {
          title: "الباقات والدفع بعملة Pi",
          body: [
            "كل حساب جديد له تجربة مجانية لمرة واحدة من رسائل قصيرة قليلة (بدون صور أو بحث في الويب أو تطبيقات متصلة). الباقات الأسبوعية وبلس وبرو وباقة الصور ترفع الحدود لمدة محددة (7 أو 30 يومًا)، وباقات الرسائل تضيف رسائل محادثة تُستخدم بعد انتهاء الحد اليومي، باشتراك أو بدونه، لمدة 30 يومًا من الشراء. كلها تُدفع مرة واحدة بعملة Pi عبر محفظة Pi، ولا تتجدد تلقائيًا. التطبيقات المتصلة متاحة في الباقات المدفوعة فقط، بعدد يومي من العمليات.",
            "يُحسب السعر بالـ Pi من سعر السوق الحالي عند بدء الشراء، ويُثبَّت لمدة 10 دقائق. المبلغ الظاهر في محفظة Pi هو ما تدفعه.",
            "لكل باقة حدود يومية تظهر قبل الشراء. المحادثات الطويلة جدًا والملفات الكبيرة جدًا تكلفتها أعلى بكثير، لذلك لكل باقة، وباقات الرسائل أيضًا، حد استخدام عادل: عند الوصول إليه تتوقف الردود حتى تخرج الأيام الأقدم من مدة الـ 7 أو 30 يومًا. قد نغيّر الأسعار والحدود لعمليات الشراء الجديدة.",
            "المهام الخلفية والمجدولة والبحث العميق تستهلك كل منها عدة رسائل من رسائل اليوم (يظهر العدد قبل البدء). تعمل دون حضورك، فراجع نتائجها، ولا تعمل المهمة إذا لم تتبقَّ رسائل كافية. تتوقف المواعيد عند انتهاء الباقة.",
            "تبدأ الباقة عند تأكيد الدفعة على بلوكتشين Pi. شراء نفس الباقة مرة أخرى يمددها، والباقة الأعلى تبدأ فورًا.",
            "مدفوعات البلوكتشين لا يمكن عكسها. إذا انقطعت عملية دفع فافتح زميل مرة أخرى في متصفح Pi، وستُستكمل أو تُلغى عند تسجيل الدخول.",
          ],
        },
        {
          title: "التطبيقات المتصلة",
          body: [
            "ربط Gmail أو أي تطبيق آخر اختياري. يعمل زميل بدونه، ولا يُربط أي تطبيق إلا إذا اخترت ذلك من الإعدادات ← التطبيقات. يفتح الربط صفحة تسجيل الدخول الخاصة بهذه الخدمة مرة واحدة.",
            "عندما توصّل تطبيقًا (مثل Gmail أو تقويم جوجل) فأنت تسمح لزميل باستخدامه نيابةً عنك عندما تطلب. العمليات التي ترسل أو تنشئ أو تغيّر أو تحذف شيئًا لا تتم إلا بعد ضغطك على «موافقة»، فراجع البطاقة قبل الموافقة — وأنت مسؤول عما توافق عليه.",
            "للخدمات المتصلة شروطها الخاصة، ويمكنك فصلها في أي وقت من الإعدادات ← التطبيقات.",
          ],
        },
        { title: "الاستخدام المسموح", body: ["لا تستخدم زميل في أي شيء غير قانوني، أو لإيذاء الآخرين، أو لانتحال شخصية حقيقية، أو لمحتوى مسيء أو مضلل، أو لمهاجمة الخدمة. قد نوقف الحسابات المخالفة."] },
        { title: "المحتوى", body: ["ما تكتبه وما يصنعه لك زميل يخصك، وأنت مسؤول عن استخدامه. الصور والملفات المولدة تُحفظ 30 يومًا فقط. أنت مسؤول عن الصفحات التي تنشرها على رابط عام، وقد نخفي أي صفحة يُبلَّغ عنها أو تخالف هذه الشروط."] },
        { title: "توفر الخدمة", body: ["الخدمة مقدمة «كما هي» وقد تتوقف أحيانًا. قد نعدّل هذه الشروط، واستمرارك في الاستخدام يعني موافقتك."] },
      ]}
    />
  );
}
