import type { LegalSection } from "@/components/LegalPage";

/** What testers are told before they sign in. Keep it true to what the owner's page shows. */
export const BETA_PRIVACY: { en: LegalSection[]; ar: LegalSection[] } = {
  en: [
    { title: "This is a test version", body: ["Your account was made for you by the owner of Zamil so you can try it and say what works. It can be stopped or deleted at any time, so keep your own copy of anything important, and don't put passwords, card numbers or other people's private information in it."] },
    { title: "What is kept", body: ["Your username, your password in a scrambled form nobody can read, your chats, memory, files, tasks and lists, so they are there when you come back.", "Pictures and files made for you: up to 30 days. Files you attach: about a day."] },
    { title: "What the owner sees", body: ["Your username, your last sign-in, what your use costs, which tools ran, and problems. The owner's page does not show your chats.", "When you rate a reply you can choose to send the question and the answer with it. Only then does the owner see them."] },
    { title: "Who else handles it", body: ["Your messages go to an AI provider to be answered (Anthropic or Meta, depending on the model). The site runs on Vercel and its data is kept with Supabase. Apps you connect yourself go through Composio.", "Other sites you connect with their own address (MCP): you sign in on their page, and the sign-in is kept encrypted here until you disconnect. What you ask Zamil to do there, and the pictures you ask it to use, are sent to that site and handled under its own rules."] },
    { title: "Deleting it", body: ["Delete chats inside Zamil whenever you like. To delete the whole account, ask the person who gave it to you: everything saved with it goes with it."] },
  ],
  ar: [
    { title: "هذه نسخة اختبار", body: ["أنشأ صاحب زميل حسابك لتجرّبه وتقول ما الذي نجح. يمكن إيقاف الحساب أو حذفه في أي وقت، فاحتفظ بنسخة من أي شيء مهم، ولا تكتب فيه كلمات مرور أو أرقام بطاقات أو معلومات خاصة بأشخاص آخرين."] },
    { title: "ما نحفظه", body: ["اسم المستخدم، وكلمة المرور بصورة مشفّرة لا يستطيع أحد قراءتها، ومحادثاتك وذاكرتك وملفاتك ومهامك وقوائمك، لتجدها عند عودتك.", "الصور والملفات المصنوعة لك: 30 يومًا كحد أقصى. الملفات التي ترفقها: نحو يوم."] },
    { title: "ما يراه صاحب الموقع", body: ["اسم المستخدم، وآخر دخول، وتكلفة استخدامك، والأدوات التي عملت، والمشاكل. صفحته لا تعرض محادثاتك.", "عند تقييم رد يمكنك أن تختار إرسال السؤال والإجابة معه، وعندها فقط يراهما."] },
    { title: "من يتعامل معها أيضًا", body: ["تُرسل رسائلك إلى مزود ذكاء اصطناعي للرد عليها (Anthropic أو Meta حسب النموذج). يعمل الموقع على Vercel، وتُحفظ بياناته لدى Supabase. التطبيقات التي تربطها بنفسك تمر عبر Composio.", "المواقع الأخرى التي تربطها بعنوانها (MCP): تسجّل الدخول في صفحتها، ويُحفظ الدخول هنا مشفّرًا حتى تفصلها. ما تطلب من زميل تنفيذه هناك، والصور التي تطلب استخدامها، تُرسل إلى ذلك الموقع وتخضع لقواعده."] },
    { title: "الحذف", body: ["احذف محادثاتك من داخل زميل متى أردت. لحذف الحساب كله، اطلب ذلك ممن أعطاك إياه، وسيُحذف معه كل ما حُفظ فيه."] },
  ],
};
