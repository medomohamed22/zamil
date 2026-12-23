import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of Service — Zamil", description: "Zamil terms of service" };

export default function TermsPage() {
  return (
    <LegalPage
      title={{ ar: "شروط الاستخدام", en: "Terms of Service" }}
      updated="December 23, 2026"
      en={[
        { title: "Acceptance", body: ["By using Zamil you agree to these terms, the Privacy Policy and the Pi Network terms that apply to your Pi account."] },
        {
          title: "The service",
          body: [
            "Zamil is an AI assistant and can make mistakes; check important information.",
            "Health, legal and financial information is general and not a substitute for a professional. In an emergency, call your local emergency number.",
            "Information about Pi Network and the live Pi price is for convenience, not financial advice. Never share your wallet passphrase with anyone, including Zamil.",
            "Video generation is not available yet; it is coming later.",
          ],
        },
        {
          title: "Plans and payments in Pi",
          body: [
            "Every new account gets a one-time free trial of a few short messages (no images, web search or connected apps). Weekly, Plus and Pro passes and the image pack raise them for a fixed time (7 or 30 days) and are paid once in Pi through the Pi Wallet — they don't renew automatically. Connected apps are included only in paid passes, with a daily number of app actions.",
            "The price in Pi is calculated from the live market rate when you start a purchase and is locked for 10 minutes. The amount shown in your Pi Wallet is the amount you pay.",
            "Each pass has daily limits, shown before you buy. Very long chats and very large files cost far more to answer, so each pass also has a fair-use ceiling: near it Zamil answers with a lighter model, and at it replies pause until earlier days drop out of the 7- or 30-day window. We may change prices and limits for new purchases.",
            "Background tasks, scheduled tasks and deep research use several of the day's messages each (shown before you start). They run without you, so check their results; a task that finds too few messages left doesn't run. Schedules stop working when the pass ends.",
            "A pass starts when the payment is confirmed on the Pi blockchain. Buying the same pass again extends it; a higher pass starts immediately.",
            "Blockchain payments can't be reversed. If something went wrong with a payment, contact us through the Pi app and we'll help.",
          ],
        },
        {
          title: "Connected apps",
          body: [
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
          title: "طبيعة الخدمة",
          body: [
            "زميل مساعد بالذكاء الاصطناعي وقد يخطئ، فراجع المعلومات المهمة.",
            "المعلومات الصحية والقانونية والمالية عامة ولا تغني عن المختص. في الطوارئ اتصل برقم الطوارئ المحلي.",
            "المعلومات عن شبكة Pi وسعر Pi اللحظي للتسهيل فقط وليست نصيحة مالية. لا تشارك كلمات محفظتك مع أي أحد، بما في ذلك زميل.",
            "إنشاء الفيديو غير متاح حاليًا، وسيُضاف لاحقًا.",
          ],
        },
        {
          title: "الباقات والدفع بعملة Pi",
          body: [
            "كل حساب جديد له تجربة مجانية لمرة واحدة من رسائل قصيرة قليلة (بدون صور أو بحث في الويب أو تطبيقات متصلة). الباقات الأسبوعية وبلس وبرو وباقة الصور ترفع الحدود لمدة محددة (7 أو 30 يومًا) وتُدفع مرة واحدة بعملة Pi عبر محفظة Pi، ولا تتجدد تلقائيًا. التطبيقات المتصلة متاحة في الباقات المدفوعة فقط، بعدد يومي من العمليات.",
            "يُحسب السعر بالـ Pi من سعر السوق الحالي عند بدء الشراء، ويُثبَّت لمدة 10 دقائق. المبلغ الظاهر في محفظة Pi هو ما تدفعه.",
            "لكل باقة حدود يومية تظهر قبل الشراء. المحادثات الطويلة جدًا والملفات الكبيرة جدًا تكلفتها أعلى بكثير، لذلك لكل باقة أيضًا حد استخدام عادل: عند الاقتراب منه يرد زميل بنموذج أخف، وعند الوصول إليه تتوقف الردود حتى تخرج الأيام الأقدم من مدة الـ 7 أو 30 يومًا. قد نغيّر الأسعار والحدود لعمليات الشراء الجديدة.",
            "المهام الخلفية والمجدولة والبحث العميق تستهلك كل منها عدة رسائل من رسائل اليوم (يظهر العدد قبل البدء). تعمل دون حضورك، فراجع نتائجها، ولا تعمل المهمة إذا لم تتبقَّ رسائل كافية. تتوقف المواعيد عند انتهاء الباقة.",
            "تبدأ الباقة عند تأكيد الدفعة على بلوكتشين Pi. شراء نفس الباقة مرة أخرى يمددها، والباقة الأعلى تبدأ فورًا.",
            "مدفوعات البلوكتشين لا يمكن عكسها. إذا حدثت مشكلة في الدفع تواصل معنا عبر تطبيق Pi وسنساعدك.",
          ],
        },
        {
          title: "التطبيقات المتصلة",
          body: [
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
