import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "سياسة الخصوصية — Zamil", description: "Zamil privacy policy" };

export default function PrivacyPage() {
  return (
    <LegalPage
      title={{ ar: "سياسة الخصوصية", en: "Privacy Policy" }}
      updated="19 ديسمبر 2026"
      ar={[
        {
          title: "من نحن",
          body: ["زميل (Zamil) مساعد ذكي يعمل من خلال الموقع zamil-two.vercel.app. توضح هذه الصفحة البيانات التي نتعامل معها وكيف نحميها."],
        },
        {
          title: "البيانات التي نجمعها",
          body: [
            "رسائلك والملفات والصور التي ترسلها: تُرسل لمعالجة الطلب ثم تُعرض لك. المحادثات نفسها محفوظة في متصفحك على جهازك، وليست على خوادمنا.",
            "الصور والفيديوهات والملفات التي يصنعها زميل: تُحفظ مؤقتًا لمدة 30 يومًا بعد ضغطها، ثم تُحذف تلقائيًا.",
            "روابط المشاركة: عند ضغطك على «مشاركة» نحفظ نسخة للقراءة فقط من المحادثة لمدة 30 يومًا، ويستطيع أي شخص معه الرابط رؤيتها.",
            "إحصاءات زيارات مجهولة الهوية (Vercel Web Analytics): عدد الزيارات والصفحات والدولة ونوع الجهاز، دون ملفات تعريف ارتباط ودون التعرف على هويتك.",
            "بيانات تشغيل بدون محتوى: مثل النموذج المستخدم وعدد التوكنز والأدوات ومدة الرد، لتحسين الخدمة والتكلفة. لا تتضمن نص رسائلك، وتُحذف بعد 90 يومًا.",
            "عند تسجيل الدخول بحساب جوجل: نستلم اسمك وبريدك الإلكتروني وصورتك فقط لإنشاء حسابك.",
            "مفتاح الـ API الخاص بك (إن أضفته): يُحفظ في متصفحك فقط، ويُرسل مع طلباتك دون تخزينه على خوادمنا.",
          ],
        },
        {
          title: "مع من نشارك البيانات",
          body: [
            "Meta: لمعالجة الرسائل وتوليد الصور والفيديو والبحث في الويب.",
            "Supabase وVercel: لاستضافة الموقع وتخزين الوسائط المؤقتة.",
            "خدمات معلومات عامة عند الحاجة فقط، دون بياناتك الشخصية: Open-Meteo للطقس، وExchangeRate-API للعملات، وويكيبيديا، وأخبار جوجل، وAladhan لمواقيت الصلاة.",
            "لا نبيع بياناتك ولا نستخدمها للإعلانات.",
          ],
        },
        {
          title: "الذاكرة",
          body: ["إذا فعّلت الذاكرة، تُحفظ المعلومات التي يتذكرها زميل في متصفحك، ويمكنك رؤيتها وحذفها في أي وقت من الإعدادات."],
        },
        {
          title: "حقوقك",
          body: [
            "يمكنك حذف محادثاتك من الإعدادات في أي وقت. الوسائط المحفوظة تُحذف تلقائيًا بعد 30 يومًا.",
            "لطلب حذف حسابك أو أي بيانات مرتبطة به، تواصل معنا وسننفذ الطلب خلال 30 يومًا.",
          ],
        },
        {
          title: "الأطفال",
          body: ["الخدمة غير موجهة للأطفال دون 13 عامًا."],
        },
        {
          title: "التغييرات",
          body: ["قد نحدّث هذه السياسة، وسنعرض تاريخ آخر تحديث أعلى الصفحة."],
        },
      ]}
      en={[
        { title: "Who we are", body: ["Zamil is an AI assistant available at zamil-two.vercel.app. This page explains what data we handle and how."] },
        {
          title: "Data we handle",
          body: [
            "Your messages, files and images are sent to process your request. Chats themselves are stored in your browser, not on our servers.",
            "Images, videos and files Zamil creates are stored compressed for 30 days, then deleted automatically.",
            "Share links: when you tap Share, a read-only copy of the chat is kept for 30 days; anyone with the link can view it.",
            "Anonymous visit statistics (Vercel Web Analytics): page views, country and device type, without cookies and without identifying you.",
            "Usage metrics without content (model, token counts, tools, duration) help us improve cost and quality. They never include your message text and are deleted after 90 days.",
            "Google sign-in: we receive only your name, email and profile picture to create your account.",
            "Your own API key (if you add one) stays in your browser and is sent with your requests; we do not store it.",
          ],
        },
        {
          title: "Who we share data with",
          body: [
            "Meta (message processing, image/video generation, web search); Supabase and Vercel (hosting and temporary media storage).",
            "Public-information services when needed, without your personal data: Open-Meteo, ExchangeRate-API, Wikipedia, Google News, Aladhan.",
            "We do not sell your data or use it for advertising.",
          ],
        },
        { title: "Memory", body: ["If you turn memory on, what Zamil remembers is stored in your browser; you can view and delete it in Settings."] },
        { title: "Your rights", body: ["Delete chats from Settings at any time. To delete your account or related data, contact us; we act within 30 days."] },
        { title: "Children", body: ["The service is not directed to children under 13."] },
      ]}
    />
  );
}
