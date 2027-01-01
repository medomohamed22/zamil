import type { Metadata } from "next";
import { BETA_PRIVACY } from "@/lib/betaPrivacy";
import { isBeta } from "@/lib/edition";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy — Zamil", description: "How Zamil, an AI assistant app on Pi Network, handles your data" };

export default function PrivacyPage() {
  if (isBeta()) return <LegalPage title={{ ar: "ما نحفظه وما نراه", en: "What we keep and see" }} updated="December 30, 2026" en={BETA_PRIVACY.en} ar={BETA_PRIVACY.ar} />;
  return (
    <LegalPage
      title={{ ar: "سياسة الخصوصية", en: "Privacy Policy" }}
      updated="January 1, 2027"
      en={[
        { title: "Who we are", body: [
            "Zamil is an AI assistant app built for Pi Network. You open it in the Pi Browser (or at zamil-two.vercel.app), sign in with your Pi account and pay for passes in Pi. This page explains what data we handle and why.",
            "Zamil is an independent app. It is not made, operated or endorsed by the Pi Core Team. Pi's own services (your Pi account, the Pi Browser and the Pi Wallet) follow Pi Network's privacy policy.",
          ] },
        {
          title: "Account (Pi Network)",
          body: [
            "Your Pi account is the only way to sign in; there is no email, phone or social sign-in. We receive only your app-specific Pi user ID and your Pi username, verified with Pi's servers. We don't ask for your email, phone number or wallet passphrase, and we never see your wallet keys.",
            "If you allow notifications, Pi may show you notifications from Zamil (for example, a payment confirmation or a reminder before your pass ends). You can turn them off in the Pi app.",
          ],
        },
        {
          title: "What we store",
          body: [
            "Your chats, memories and projects, so you can use them on any device. You can delete them in Settings at any time.",
            "Memory: Zamil may save short facts you share that help later — your name, work, language and the style you like — by itself or when you ask. It never saves passwords, card or ID numbers, exact addresses, or health, religious, political or sexual details. See and delete them in Settings → Memory, or turn memory off. When something changes, its earlier value is kept as history with the memory. Once a week Zamil joins duplicates and removes what no longer matters (never what you asked it to remember), and you can undo it. Temporary chats are never remembered.",
            "Images and files Zamil creates are stored for 30 days at most, then deleted automatically.",
            "Your brand: when Zamil makes a logo for you, it keeps the logo, its colours and the contact details you gave for it, to use them in your next designs. Ask Zamil to delete it at any time.",
            "Photos and design files you ask Zamil to change: the original is kept for about a day in our private storage. The work is done on a separate computer of our hosting provider that has no internet access, is used for your chat only and is erased within minutes.",
            "Share links: when you tap Share, a read-only copy of that chat is kept for 30 days; anyone with the link can view it.",
            "Your plan and payments: the Pi payment ID, the amount in Pi, the transaction ID and the date. Payments are made in Pi through the Pi Wallet; we never handle card or bank details.",
            "Safety: we count refused attempts (for example a false sign-in) with a fingerprint of the visitor's internet address, never the address itself, for 30 days.",
            "Background tasks: the request, the recent messages it needs and the result, kept for 30 days or until you delete them in Tasks. Schedules, reminders and saved skills are kept until you delete them.",
            "Assistants and the file library: the assistants you make, and the text of the files you add to the library (not the original files), kept until you delete them. When you add a file, its text (up to about the first 300 pages) is sent once to the AI provider to write a short search note for each part. After that, only the parts that match your question are sent.",
            "My space: the records you ask Zamil to write down, your study cards and the pages you publish, kept until you delete them there. A published page can be opened by anyone with its link; people can report it, and we keep only a one-way fingerprint of who reported. An automatic check by the AI provider runs before a page goes public.",
            "Your location: only when you tap Share my location. It is written into your message, where you can see and delete it before sending; we don't track it.",
            "Usage counts: which features, screens and limits you reach and how many times a day, linked to your account ID. Never the content of your messages or files. Used to improve Zamil and keep it safe. Only the owner of Zamil can see them, as totals or for one account together with its username, plan, payments and what it costs us. Deleted after 90 days.",
            "Notes and gifts: Zamil may send you a short note or a gift inside the app. We keep the note for up to 60 days, and a record of the gift for up to a year.",
            "Python code on your files runs on your own device when it can; the output needed to answer is then sent like any message. Files you attach are uploaded and opened by the AI provider. PDF, Word, Excel and PowerPoint originals, and the copies Zamil edits for you, stay in our private storage for about a day (two at most) so you can ask for changes, then are deleted; other files are deleted as soon as they are read; the provider's copy expires after 3 days, and the text we read from it for follow-up questions after 2 days. The text also stays in your chat on your devices.",
            "Video and sound files you attach stay on your device: Zamil Studio cuts and exports them there. Only their length, size and a small sheet of frames go to the AI provider so it can understand your request. In Pi Browser, a video you save passes through our private storage for about a day, because that browser downloads only from the web.",
            "Usage counts (how many messages, images, app actions and so on you used each day) to apply daily limits, kept for 35 days. What your usage costs us per day (amounts only, no content) is kept for 120 days, to apply fair use.",
            "Service metrics without content (model, token counts, tools used, duration) to keep costs and quality in check, deleted after 90 days.",
            "If you dislike a reply, you can tell us why. Your message and that reply are attached only if you tick the box; emails, long numbers and link details are removed automatically first, the Zamil team reads them to fix the mistake (with the AI provider's help), and they are deleted after 90 days. From them an automatic report says what went wrong and may suggest a general rule without any personal details; a rule is used only after the owner of Zamil approves it. When a reply fails we keep only the kind of failure and the tools used.",
            "Anonymous visit statistics (Vercel Web Analytics): pages, country and device type, without cookies.",
          ],
        },
        {
          title: "Connected apps (optional, paid passes)",
          body: [
            "Connecting apps is optional: Zamil works without any of them, and nothing is connected unless you choose to.",
            "If you connect an app (for example Gmail, Outlook, Google Calendar, Google Tasks, Todoist, Google Drive, Sheets, Docs, Notion, GitHub, Slack, YouTube, LinkedIn or Zoom) in Settings → Apps, you sign in with that service through Composio, which keeps the access securely; Zamil never sees your passwords or tokens.",
            "Zamil uses a connected app only when you ask in a chat. Anything that sends, creates, changes or deletes something waits for you to tap Approve on a card. What it reads (for example email subjects) is used to answer you and appears in that chat; we don't keep a separate copy.",
            "Disconnect any app in Settings → Apps at any time; you can also remove the access from your Google or other account settings.",
            "Other sites you connect with their own address (MCP), also optional: you sign in on their page, and that sign-in is kept encrypted here until you disconnect. What you ask Zamil to do there, and the pictures you ask it to use, are sent to that site and handled under its own rules.",
          ],
        },
        {
          title: "Who processes your data",
          body: [
            "Pi Network (sign-in, payments, notifications); Anthropic (Claude) and Meta (Muse) — the AI models that answer your messages and search the web; Meta also makes and edits images; Composio (connected apps, only if you connect one); Supabase and Vercel (hosting and storage).",
            "Public-information services, called without your personal data: Open-Meteo (weather), ExchangeRate-API (currencies), Wikipedia, Wikimedia Commons and Openverse (free photos and logos: only the words searched for), Google News, Aladhan (prayer times), OpenStreetMap services (places and distances: the area or point you search) and OKX (the live Pi price used to price passes).",
            "We don't sell your data or use it for advertising.",
          ],
        },
        { title: "Your choices", body: ["You can delete your own data at any time: chats and memories in Settings, background tasks and schedules in Tasks, records, study cards and published pages in My space, and assistants and files where you made them. Connected apps can be disconnected in Settings → Apps.", "To delete everything at once, use Settings → Delete my account and all my data. It takes effect immediately and can't be undone; pictures, files and share links are deleted within 30 days of being made. We keep only a one-way mark of the deleted account, so the free trial isn't given twice, with the number of payments and the total Pi paid: no name, no ID and no content. Payments themselves stay on the Pi blockchain."] },
        { title: "Children", body: ["Zamil is not directed to children under 13."] },
        { title: "Changes", body: ["We may update this policy; the date at the top shows the latest version."] },
      ]}
      ar={[
        { title: "من نحن", body: [
            "زميل تطبيق مساعد ذكي مصمم لشبكة Pi. تفتحه في متصفح Pi (أو على zamil-two.vercel.app)، وتسجّل الدخول بحسابك في Pi، وتدفع ثمن الباقات بعملة Pi. توضح هذه الصفحة البيانات التي نتعامل معها ولماذا.",
            "زميل تطبيق مستقل، لم يصنعه فريق Pi الأساسي ولا يديره ولا يتبناه. خدمات Pi نفسها (حسابك في Pi ومتصفح Pi ومحفظة Pi) تخضع لسياسة خصوصية شبكة Pi.",
          ] },
        {
          title: "الحساب (Pi Network)",
          body: [
            "حسابك في Pi هو الطريقة الوحيدة لتسجيل الدخول، ولا يوجد دخول بالإيميل أو الهاتف أو حسابات التواصل. نستلم فقط معرّفك الخاص بالتطبيق واسم المستخدم في Pi بعد التحقق منهما عند خوادم Pi. لا نطلب إيميلك أو رقم هاتفك أو كلمات محفظتك، ولا نرى مفاتيح محفظتك أبدًا.",
            "إذا سمحت بالإشعارات، قد يعرض لك Pi إشعارات من زميل (مثل تأكيد الدفع أو تذكير قبل انتهاء باقتك)، ويمكنك إيقافها من تطبيق Pi.",
          ],
        },
        {
          title: "ما نحفظه",
          body: [
            "محادثاتك وذاكرتك ومشاريعك، لتستخدمها من أي جهاز، ويمكنك حذفها من الإعدادات في أي وقت.",
            "الذاكرة: قد يحفظ زميل معلومات قصيرة تفيد لاحقًا — اسمك وعملك ولغتك والأسلوب الذي تحبه — من تلقاء نفسه أو عندما تطلب. لا يحفظ أبدًا كلمات السر أو أرقام البطاقات والهوية أو العناوين الدقيقة أو التفاصيل الصحية أو الدينية أو السياسية أو الجنسية. يمكنك رؤيتها وحذفها من الإعدادات ← الذاكرة أو إيقاف الذاكرة. عندما تتغيّر معلومة تُحفظ قيمتها السابقة معها كتاريخ. ومرة كل أسبوع يدمج زميل المكرر ويحذف ما لم يعد مهمًا (ولا يحذف أبدًا ما طلبت تذكّره)، ويمكنك التراجع. المحادثات المؤقتة لا تُحفظ أبدًا.",
            "الصور والملفات التي يصنعها زميل تُحفظ لمدة 30 يومًا كحد أقصى ثم تُحذف تلقائيًا.",
            "هويتك: عندما يصنع زميل شعارًا لك يحتفظ بالشعار وألوانه وبيانات التواصل التي أعطيتها له، ليستخدمها في تصميماتك التالية. اطلب من زميل حذفها في أي وقت.",
            "الصور وملفات التصميم التي تطلب تعديلها: يُحفظ الأصل نحو يوم في مساحتنا الخاصة. ويتم العمل على جهاز منفصل لدى مزود الاستضافة لا يتصل بالإنترنت، ويُستخدم لمحادثتك وحدها، ويُمسح خلال دقائق.",
            "روابط المشاركة: عند الضغط على «مشاركة» نحفظ نسخة للقراءة فقط لمدة 30 يومًا، ويراها أي شخص معه الرابط.",
            "باقتك ومدفوعاتك: معرّف الدفعة في Pi والمبلغ بعملة Pi ومعرّف المعاملة والتاريخ. الدفع يتم بعملة Pi عبر محفظة Pi، ولا نتعامل مع بطاقات أو حسابات بنكية.",
            "الأمان: نعدّ المحاولات المرفوضة (مثل دخول مزوّر) مع بصمة لعنوان الزائر على الإنترنت، وليس العنوان نفسه، لمدة 30 يومًا.",
            "المهام الخلفية: الطلب والرسائل الأخيرة اللازمة له والنتيجة، وتُحفظ 30 يومًا أو حتى تحذفها من صفحة المهام. المواعيد والتذكيرات والمهارات المحفوظة تبقى حتى تحذفها.",
            "المساعدون ومكتبة الملفات: المساعدون الذين تنشئهم، ونص الملفات التي تضيفها إلى المكتبة (وليس الملفات الأصلية)، وتبقى حتى تحذفها. عند إضافة ملف يُرسل نصه مرة واحدة (حتى أول 300 صفحة تقريبًا) إلى مزود الذكاء الاصطناعي ليكتب ملاحظة بحث قصيرة لكل جزء، وبعدها تُرسل الأجزاء المطابقة لسؤالك فقط.",
            "مساحتي: السجلات التي تطلب من زميل كتابتها، وبطاقات المذاكرة، والصفحات التي تنشرها، وتبقى حتى تحذفها من هناك. الصفحة المنشورة يفتحها أي شخص معه الرابط ويمكن الإبلاغ عنها، ولا نحتفظ عن المبلِّغ إلا ببصمة لا تكشف هويته. وتُفحص الصفحة آليًا لدى مزود الذكاء الاصطناعي قبل نشرها.",
            "موقعك: فقط عندما تضغط «مشاركة موقعي»، فيُكتب داخل رسالتك حيث تراه ويمكنك حذفه قبل الإرسال، ولا نتتبعه.",
            "أعداد الاستخدام: الميزات والصفحات التي تستخدمها والحدود التي تصل إليها وعدد المرات في اليوم، مرتبطة برقم حسابك، ولا تشمل أبدًا محتوى رسائلك أو ملفاتك. نستخدمها لتحسين زميل وحمايته. لا يراها إلا صاحب زميل، كمجاميع أو لحساب واحد مع اسم المستخدم والباقة والمدفوعات وتكلفته علينا. تُحذف بعد 90 يومًا.",
            "الرسائل والهدايا: قد يرسل لك زميل رسالة قصيرة أو هدية داخل التطبيق. نحتفظ بالرسالة 60 يومًا كحد أقصى، وبسجل الهدية سنة كحد أقصى.",
            "تشغيل Python على ملفاتك يتم على جهازك متى أمكن، ثم يُرسل الناتج اللازم للرد مثل أي رسالة. الملفات التي ترفقها تُرفع ويفتحها مزود الذكاء الاصطناعي. تبقى ملفات PDF وWord وExcel وPowerPoint الأصلية، والنسخ التي يعدّلها زميل لك، في مساحة تخزين خاصة لدينا نحو يوم (يومين بحد أقصى) حتى تتمكن من طلب تعديلها ثم تُحذف، أما باقي الملفات فتُحذف بمجرد قراءتها، وتنتهي نسخة المزود بعد 3 أيام، والنص الذي نقرؤه منها للأسئلة التالية بعد يومين. ويبقى النص أيضًا في محادثتك على أجهزتك.",
            "ملفات الفيديو والصوت التي ترفقها تبقى على جهازك، ويقصّها استوديو زميل ويصدّرها هناك. يصل إلى مزود الذكاء الاصطناعي طولها ومقاسها ولقطات صغيرة منها فقط ليفهم طلبك. وفي متصفح Pi يمر الفيديو الذي تحفظه بمساحتنا الخاصة نحو يوم، لأنه لا ينزّل إلا من الإنترنت.",
            "عدادات الاستخدام اليومي (الرسائل والصور وعمليات التطبيقات…) لتطبيق الحدود، وتُحفظ 35 يومًا. وتكلفة استخدامك اليومية علينا (أرقام فقط بلا محتوى) تُحفظ 120 يومًا لتطبيق الاستخدام العادل.",
            "بيانات تشغيل بدون محتوى (النموذج وعدد التوكنز والأدوات والمدة)، وتُحذف بعد 90 يومًا.",
            "إذا لم يعجبك رد يمكنك أن تخبرنا بالسبب. لا تُرفق رسالتك وهذا الرد إلا إذا وضعت علامة بنفسك؛ تُحذف منها تلقائيًا الإيميلات والأرقام الطويلة وتفاصيل الروابط أولًا، ويقرؤها فريق زميل لإصلاح الخطأ (بمساعدة مزود الذكاء الاصطناعي)، ثم تُحذف بعد 90 يومًا. ويُستخرج منها تقرير آلي يوضح سبب الخطأ، وقد يقترح قاعدة عامة بلا أي تفاصيل شخصية، ولا تُستخدم القاعدة إلا بعد موافقة صاحب زميل. وعند فشل رد نحتفظ بنوع الفشل والأدوات المستخدمة فقط.",
            "إحصاءات زيارات مجهولة الهوية (Vercel Web Analytics) دون ملفات تعريف ارتباط.",
          ],
        },
        {
          title: "التطبيقات المتصلة (اختيارية، في الباقات المدفوعة)",
          body: [
            "ربط التطبيقات اختياري: يعمل زميل بدونها، ولا يُربط أي تطبيق إلا إذا اخترت ذلك.",
            "إذا وصّلت تطبيقًا (مثل Gmail أو Outlook أو تقويم جوجل أو مهام جوجل أو Todoist أو Google Drive أو Sheets أو Docs أو Notion أو GitHub أو Slack أو يوتيوب أو LinkedIn أو Zoom) من الإعدادات ← التطبيقات، فإنك تسجّل الدخول في هذه الخدمة عبر Composio التي تحتفظ بصلاحية الوصول بأمان، ولا يرى زميل كلمات سرك أو مفاتيح الوصول.",
            "يستخدم زميل التطبيق المتصل فقط عندما تطلب ذلك في المحادثة. أي عملية ترسل أو تنشئ أو تغيّر أو تحذف شيئًا تنتظر ضغطك على «موافقة» في بطاقة. ما يقرؤه (مثل عناوين الإيميلات) يُستخدم للرد عليك ويظهر في تلك المحادثة، ولا نحتفظ بنسخة منفصلة.",
            "افصل أي تطبيق من الإعدادات ← التطبيقات في أي وقت، ويمكنك أيضًا إلغاء الصلاحية من إعدادات حسابك في جوجل أو غيره.",
            "المواقع الأخرى التي تربطها بعنوانها (MCP)، وهي اختيارية أيضًا: تسجّل الدخول في صفحتها، ويُحفظ الدخول هنا مشفّرًا حتى تفصلها. ما تطلب من زميل تنفيذه هناك، والصور التي تطلب استخدامها، تُرسل إلى ذلك الموقع وتخضع لقواعده.",
          ],
        },
        {
          title: "من يعالج بياناتك",
          body: [
            "شبكة Pi (الدخول والدفع والإشعارات)، وAnthropic ‏(Claude) وMeta ‏(Muse) — نماذج الذكاء الاصطناعي التي ترد على رسائلك وتبحث في الويب، وMeta تصنع الصور وتعدّلها أيضًا، وComposio (التطبيقات المتصلة، فقط إذا وصّلت تطبيقًا)، وSupabase وVercel (الاستضافة والتخزين).",
            "خدمات معلومات عامة دون بياناتك الشخصية: Open-Meteo للطقس، وExchangeRate-API للعملات، وويكيبيديا، وWikimedia Commons وOpenverse (صور وشعارات مجانية: تصلها كلمات البحث فقط)، وأخبار جوجل، وAladhan لمواقيت الصلاة، وخدمات OpenStreetMap للأماكن والمسافات (المنطقة أو النقطة التي تبحث حولها)، وOKX لسعر Pi الحالي المستخدم في تسعير الباقات.",
            "لا نبيع بياناتك ولا نستخدمها للإعلانات.",
          ],
        },
        { title: "اختياراتك", body: ["يمكنك حذف بياناتك بنفسك في أي وقت: المحادثات والذاكرة من الإعدادات، والمهام والمواعيد من صفحة المهام، والسجلات وبطاقات المذاكرة والصفحات المنشورة من «مساحتي»، والمساعدون والملفات من مكانها. ويمكنك فصل التطبيقات المتصلة من الإعدادات ← التطبيقات.", "لحذف كل شيء مرة واحدة استخدم الإعدادات ← حذف حسابي وكل بياناتي. يتم الحذف فورًا ولا يمكن التراجع عنه، أما الصور والملفات وروابط المشاركة فتُحذف خلال 30 يومًا من إنشائها. لا نحتفظ إلا بعلامة لا تكشف صاحب الحساب المحذوف، حتى لا تُمنح التجربة المجانية مرتين، ومعها عدد المدفوعات ومجموع Pi المدفوع، بلا اسم أو معرّف أو محتوى. وتبقى المدفوعات نفسها مسجلة على بلوكتشين Pi."] },
        { title: "الأطفال", body: ["زميل غير موجه للأطفال دون 13 عامًا."] },
        { title: "التغييرات", body: ["قد نحدّث هذه السياسة، والتاريخ في الأعلى يوضح آخر نسخة."] },
      ]}
    />
  );
}
