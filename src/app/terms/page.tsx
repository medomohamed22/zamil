import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "شروط الاستخدام — Zamil", description: "Zamil terms of service" };

export default function TermsPage() {
  return (
    <LegalPage
      title={{ ar: "شروط الاستخدام", en: "Terms of Service" }}
      updated="19 ديسمبر 2026"
      ar={[
        { title: "قبول الشروط", body: ["باستخدامك زميل فأنت توافق على هذه الشروط وعلى سياسة الخصوصية."] },
        {
          title: "طبيعة الخدمة",
          body: [
            "زميل مساعد يعمل بالذكاء الاصطناعي، وقد يخطئ. راجع المعلومات المهمة قبل الاعتماد عليها.",
            "المعلومات الصحية والقانونية والمالية عامة وللتوعية فقط، ولا تغني عن الطبيب أو المحامي أو المختص. في الحالات الطارئة اتصل بالإسعاف فورًا.",
          ],
        },
        {
          title: "الاستخدام المسموح",
          body: [
            "لا تستخدم زميل في أي شيء غير قانوني، أو لإيذاء الآخرين، أو لانتحال شخصية حقيقية، أو لصنع محتوى مسيء أو مضلل، أو لمحاولة اختراق الخدمة أو إرهاقها.",
            "قد نضع حدودًا للاستخدام اليومي، ونوقف أي حساب يخالف هذه الشروط.",
          ],
        },
        {
          title: "المحتوى",
          body: [
            "ما تكتبه وما يصنعه لك زميل من نصوص وصور وملفات يخصك، وأنت مسؤول عن طريقة استخدامه ونشره.",
            "تُحفظ الوسائط المولدة 30 يومًا فقط، فاحفظ نسخة عندك مما تحتاجه.",
          ],
        },
        {
          title: "الاشتراك المدفوع (Pro)",
          body: [
            "يُدفع اشتراك Pro شهريًا بالدولار عبر Polar (Polar.sh)، وهي البائع المسجّل للمعاملة وتتولى الضرائب والفواتير.",
            "يتجدد الاشتراك تلقائيًا كل شهر، ويمكنك إلغاؤه في أي وقت من الإعدادات ← إدارة الاشتراك، ويستمر حتى نهاية الفترة المدفوعة.",
            "لطلب استرداد المبلغ تواصل معنا خلال 14 يومًا من الدفع.",
          ],
        },
        { title: "توفر الخدمة", body: ["نسعى لأن تعمل الخدمة دائمًا، لكن قد تتوقف أحيانًا للصيانة أو لأسباب خارجة عن إرادتنا، والخدمة مقدمة «كما هي»."] },
        { title: "التغييرات", body: ["قد نعدّل هذه الشروط، واستمرارك في الاستخدام بعد التعديل يعني موافقتك عليها."] },
      ]}
      en={[
        { title: "Acceptance", body: ["By using Zamil you agree to these terms and to the Privacy Policy."] },
        {
          title: "The service",
          body: [
            "Zamil is an AI assistant and can make mistakes; verify important information.",
            "Health, legal and financial information is general and not a substitute for a professional. In an emergency, call emergency services.",
          ],
        },
        {
          title: "Acceptable use",
          body: [
            "Do not use Zamil for anything illegal, to harm others, to impersonate real people, to create abusive or misleading content, or to attack or overload the service.",
            "We may set daily usage limits and suspend accounts that break these terms.",
          ],
        },
        { title: "Content", body: ["Your inputs and the outputs Zamil makes for you are yours; you are responsible for how you use them. Generated media is kept for 30 days only."] },
        {
          title: "Paid plan (Pro)",
          body: [
            "Pro is billed monthly in USD through Polar (polar.sh), the merchant of record, which handles taxes and invoices.",
            "It renews automatically; cancel any time in Settings → Manage subscription and keep Pro until the end of the paid period. For a refund, contact us within 14 days of payment.",
          ],
        },
        { title: "Availability", body: ["The service is provided as is and may be unavailable at times."] },
      ]}
    />
  );
}
