import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of Service — Zamil", description: "Zamil terms of service" };

export default function TermsPage() {
  return (
    <LegalPage
      title={{ ar: "شروط الاستخدام", en: "Terms of Service" }}
      updated="December 19, 2026"
      en={[
        { title: "Acceptance", body: ["By using Zamil you agree to these terms, the Privacy Policy and the Pi Network terms that apply to your Pi account."] },
        {
          title: "The service",
          body: [
            "Zamil is an AI assistant and can make mistakes; check important information.",
            "Health, legal and financial information is general and not a substitute for a professional. In an emergency, call your local emergency number.",
          ],
        },
        {
          title: "Plans and payments in Pi",
          body: [
            "The free plan has daily limits. Weekly, Plus and Pro passes and the image pack raise them for a fixed time (7 or 30 days) and are paid once in Pi through the Pi Wallet — they don't renew automatically.",
            "The price in Pi is calculated from the live market rate when you start a purchase and is locked for 10 minutes. The amount shown in your Pi Wallet is the amount you pay.",
            "A pass starts when the payment is confirmed on the Pi blockchain. Buying the same pass again extends it; a higher pass starts immediately.",
            "Blockchain payments can't be reversed. If something went wrong with a payment, contact us through the Pi app and we'll help.",
          ],
        },
        {
          title: "Acceptable use",
          body: [
            "Don't use Zamil for anything illegal, to harm others, to impersonate real people, to create abusive or misleading content, or to attack or overload the service. We may suspend accounts that do.",
          ],
        },
        { title: "Content", body: ["What you write and what Zamil makes for you are yours; you are responsible for how you use them. Generated media is kept for 30 days only."] },
        { title: "Availability", body: ["The service is provided as is and may sometimes be unavailable. We may change these terms; continuing to use Zamil means you accept the changes."] },
      ]}
      ar={[
        { title: "قبول الشروط", body: ["باستخدامك زميل فأنت توافق على هذه الشروط وسياسة الخصوصية وشروط شبكة Pi الخاصة بحسابك."] },
        {
          title: "طبيعة الخدمة",
          body: [
            "زميل مساعد بالذكاء الاصطناعي وقد يخطئ، فراجع المعلومات المهمة.",
            "المعلومات الصحية والقانونية والمالية عامة ولا تغني عن المختص. في الطوارئ اتصل برقم الطوارئ المحلي.",
          ],
        },
        {
          title: "الباقات والدفع بعملة Pi",
          body: [
            "الباقة المجانية لها حدود يومية. الباقات الأسبوعية وبلس وبرو وباقة الصور ترفع الحدود لمدة محددة (7 أو 30 يومًا) وتُدفع مرة واحدة بعملة Pi عبر محفظة Pi، ولا تتجدد تلقائيًا.",
            "يُحسب السعر بالـ Pi من سعر السوق الحالي عند بدء الشراء، ويُثبَّت لمدة 10 دقائق. المبلغ الظاهر في محفظة Pi هو ما تدفعه.",
            "تبدأ الباقة عند تأكيد الدفعة على بلوكتشين Pi. شراء نفس الباقة مرة أخرى يمددها، والباقة الأعلى تبدأ فورًا.",
            "مدفوعات البلوكتشين لا يمكن عكسها. إذا حدثت مشكلة في الدفع تواصل معنا عبر تطبيق Pi وسنساعدك.",
          ],
        },
        { title: "الاستخدام المسموح", body: ["لا تستخدم زميل في أي شيء غير قانوني، أو لإيذاء الآخرين، أو لانتحال شخصية حقيقية، أو لمحتوى مسيء أو مضلل، أو لمهاجمة الخدمة. قد نوقف الحسابات المخالفة."] },
        { title: "المحتوى", body: ["ما تكتبه وما يصنعه لك زميل يخصك، وأنت مسؤول عن استخدامه. الوسائط المولدة تُحفظ 30 يومًا فقط."] },
        { title: "توفر الخدمة", body: ["الخدمة مقدمة «كما هي» وقد تتوقف أحيانًا. قد نعدّل هذه الشروط، واستمرارك في الاستخدام يعني موافقتك."] },
      ]}
    />
  );
}
