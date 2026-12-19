/**
 * Zamil i18n — English + Arabic UI strings.
 *
 * UI language (this file) and reply language are independent: the UI follows
 * the EN/AR toggle, while the agent's replies follow the language of the
 * user's most recent message (see the system prompt in lib/agents.ts and
 * the demo fallback in lib/ai/fallback.ts).
 */

export type UILang = "en" | "ar";

export const LANG_STORAGE_KEY = "zamil-ui-lang";

export function detectInitialLang(): UILang {
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (stored === "ar" || stored === "en") return stored;
    } catch {
      // Ignore storage errors.
    }
    if (typeof navigator !== "undefined") {
      return navigator.language.toLowerCase().startsWith("ar") ? "ar" : "en";
    }
  }
  return "en";
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** True when the text contains Arabic script — used for reply-language detection. */
export function isArabicText(text: string): boolean {
  return ARABIC_RE.test(text);
}

type Dict = Record<string, string>;

const EN: Dict = {
  tagline: "Your AI teammate, always working.",
  newChat: "New chat",
  chatHistory: "Chat history",
  tasks: "Tasks",
  settings: "Settings",
  menu: "Menu",
  close: "Close",
  noChats: "No chats yet",
  deleteChat: "Delete chat",
  greetingMorning: "Good morning",
  greetingAfternoon: "Good afternoon",
  greetingEvening: "Good evening",
  greetingSub: "How can I help you?",
  composerPlaceholder: "Ask Zamil…",
  sendMessage: "Send message",
  typing: "Zamil is typing",
  creatingFile: "Preparing your file…",
  creatingFilePdf: "Preparing your PDF…",
  creatingFileDocx: "Preparing your Word document…",
  creatingFileXlsx: "Preparing your Excel spreadsheet…",
  creatingFilePptx: "Preparing your PowerPoint…",
  demoBanner:
    "Demo mode — replies are generated locally. Add your key in Settings → AI Connection to connect the live model.",
  tasksSubtitle: "Everything Zamil is working on for you.",
  noTasks: "No tasks yet",
  noTasksSub: "Ask Zamil to do something and it will show up here.",
  inProgress: "In progress",
  completed: "Completed",
  progressLabel: "Progress",
  showSteps: "Show steps",
  hideSteps: "Hide steps",
  sources: "Sources",
  download: "Download",
  fileSize: "Size",
  draftLabel: "Draft",
  approved: "Approved",
  approve: "Approve",
  edit: "Edit",
  saveDraft: "Save draft",
  cancel: "Cancel",
  editDraft: "Edit draft",
  settingsSub: "Model, mode and your AI teammate.",
  modelSection: "Model",
  provider: "Provider",
  modelLabel: "Model",
  modeLabel: "Mode",
  live: "Live",
  demoMode: "Demo mode",
  notConnected: "Not connected yet",
  demoNote:
    "Demo mode — replies are generated locally on this device. Add your key in AI Connection below, or set META_API_KEY in the environment. The key is never stored in the code.",
  aiConnection: "AI Connection",
  aiConnectionSub:
    "Use your own Meta API key to chat with the live model — no server setup needed.",
  apiKey: "API key",
  apiKeyPlaceholder: "Paste your Meta API key",
  showKey: "Show API key",
  hideKey: "Hide API key",
  refreshModels: "Refresh models",
  loading: "Loading...",
  enterKeyFirst: "Enter your API key first.",
  loadModelsError: "Couldn't load models — check your key and try again.",
  modelId: "Model id:",
  webSearch: "Web search",
  webSearchSub: "Let the live model search the web and cite its sources.",
  thinkingLevel: "Thinking level",
  thinkingSub: "How deeply Zamil thinks before answering.",
  thinkingMinimal: "Minimal",
  thinkingLow: "Low",
  thinkingMedium: "Medium",
  thinkingHigh: "High",
  thinkingMinimalDesc: "Fastest, shortest answers.",
  thinkingLowDesc: "Quick answers for simple questions.",
  thinkingMediumDesc: "Balanced depth and speed.",
  thinkingHighDesc: "Deepest thinking, slowest replies.",
  thinkingLabel: "Thinking:",
  save: "Save",
  removeKey: "Remove key",
  savedWithKey: "Saved — chats will now use your key.",
  savedNoKey: "Saved — no key set, chats stay in demo mode.",
  keyRemoved: "Key removed — chats are back in demo mode.",
  activeModel: "Active model:",
  lastReply: "Last reply:",
  liveReply: "Live",
  demoReply: "Demo",
  notTested: "Not tested yet",
  keyNote:
    "Your key is stored only in this browser and is sent only to this site's server to call Meta's API.",
  language: "Language",
  languageSub: "Interface language and reading direction.",
  english: "English",
  arabic: "Arabic",
  historySection: "Chat history",
  historyNote:
    "Chats are stored only in this browser (localStorage). Clearing them cannot be undone.",
  clearHistory: "Clear all chat history",
  cantReach:
    "I couldn't reach the agent service. Please check your connection and try again.",
  noReply: "I couldn't produce a reply. Please try again.",
  errRateLimit:
    "Too many requests right now. Wait a moment, or add your own Meta API key in Settings.",
  working: "Working…",
  readAloud: "Read aloud",
  stopReading: "Stop reading",
  adjustReply: "Adjust",
  shorter: "Shorter",
  longer: "Longer",
  smarter: "Smarter",
  simpler: "Simpler",
  retry: "Retry",
  savedToMemory: "Saved to memory",
  forgotMemory: "Removed from memory",
  tempChat: "Temporary chat",
  tempChatHint: "Not saved and not used for memory.",
  offlineBanner: "You're offline. Messages will send when you reconnect.",
  queued: "Waiting for connection…",
  sourcesCount: "Sources ({n})",
  onboardTitle: "Connect Zamil to start",
  onboardStep1: "Get a free API key from Meta (dev.meta.ai).",
  onboardStep2: "Open Settings and paste it in \"AI connection\".",
  onboardStep3: "Ask anything: images, files, weather, news…",
  onboardCta: "Open settings",
  toolsMenu: "Tools",
  takePhoto: "Take a photo",
  hintImage: "Create an image",
  hintSearch: "Search the web",
  hintFile: "Make a file (PDF, Word, Excel, slides)",
  hintStudy: "Study mode",
  hintCode: "Run code / analyse data",
  hintVideo: "Create a video",
  removeHint: "Remove tool",
  needKeyReply: "Zamil needs a Meta API key to answer. Open Settings → AI connection and paste your key, then ask again.",
  searchChats: "Search chats",
  library: "Library",
  projects: "Projects",
  noSearchResults: "No chats match your search.",
  pinned: "Pinned",
  today: "Today",
  yesterday: "Yesterday",
  previous7: "Previous 7 days",
  older: "Older",
  rename: "Rename",
  chatOptions: "Chat options",
  pin: "Pin",
  unpin: "Unpin",
  hideSidebar: "Hide sidebar",
  showSidebar: "Show sidebar",
  suggestions: "Suggestions",
  errTooLarge: "This chat is too large to send. Start a new chat, or remove some attachments.",
  memorySection: "Memory",
  memoryNote: "Zamil remembers useful facts you share (name, work, preferences) to help in future chats. Stored only in this browser for now.",
  memoryEmpty: "Nothing saved yet. Say “remember that…” in a chat.",
  memoryDelete: "Delete memory",
  creatingVideo: "Creating video…",
  videoUnavailable: "Video expired (kept 30 days)",
  voiceInput: "Voice input",
  voiceStop: "Stop listening",
  listening: "Listening…",
  plan: "Plan",
  fileReading: "Reading…",
  fileRead: "read",
  fileNotRead: "Couldn't read — name only",
  fileTooLarge: "Files up to 4 MB can be read.",
  fileUnreadable: "Couldn't read this file.",
  creatingImage: "Creating image…",
  viewImage: "View image",
  imageViewer: "Image viewer",
  imageUnavailable: "Image expired (kept 30 days)",
  errInvalidKey: "Your Meta API key was rejected. Check it in Settings.",
  errModel: "The selected model isn't available for your key. Pick another one in Settings.",
  stop: "Stop",
  stopGeneration: "Stop generating",
  copy: "Copy",
  copied: "Copied",
  regenerate: "Regenerate",
  like: "Good reply",
  dislike: "Bad reply",
  editMessage: "Edit message",
  saveEdit: "Save",
  jumpToLatest: "Jump to latest",
  attachFile: "Attach a file or photo",
  removeAttachment: "Remove attachment",
  copyCode: "Copy code",
  codeCopied: "Code copied",
  theme: "Appearance",
  themeSub: "Light or inverted black — the same black & white identity.",
  themeLight: "Light",
  themeDark: "Dark",
};

const AR: Dict = {
  tagline: "زميلك الذكي، يعمل دائمًا.",
  newChat: "محادثة جديدة",
  chatHistory: "سجل المحادثات",
  tasks: "المهام",
  settings: "الإعدادات",
  menu: "القائمة",
  close: "إغلاق",
  noChats: "لا توجد محادثات بعد",
  deleteChat: "حذف المحادثة",
  greetingMorning: "صباح الخير",
  greetingAfternoon: "مساء الخير",
  greetingEvening: "مساء الخير",
  greetingSub: "كيف يمكنني مساعدتك؟",
  composerPlaceholder: "اسأل زميل…",
  sendMessage: "إرسال الرسالة",
  typing: "زميل يكتب",
  creatingFile: "جارٍ إنشاء الملف…",
  creatingFilePdf: "جارٍ إنشاء ملف PDF…",
  creatingFileDocx: "جارٍ إنشاء مستند Word…",
  creatingFileXlsx: "جارٍ إنشاء جدول Excel…",
  creatingFilePptx: "جارٍ إنشاء عرض PowerPoint…",
  demoBanner:
    "الوضع التجريبي — الردود تُنشأ محليًا. أضف مفتاحك في الإعدادات ← اتصال الذكاء الاصطناعي للاتصال بالنموذج المباشر.",
  tasksSubtitle: "كل ما يعمل عليه زميل من أجلك.",
  noTasks: "لا توجد مهام بعد",
  noTasksSub: "اطلب من زميل تنفيذ شيء وسيظهر هنا.",
  inProgress: "قيد التنفيذ",
  completed: "مكتمل",
  progressLabel: "التقدم",
  showSteps: "عرض الخطوات",
  hideSteps: "إخفاء الخطوات",
  sources: "المصادر",
  download: "تنزيل",
  fileSize: "الحجم",
  draftLabel: "مسودة",
  approved: "تم الاعتماد",
  approve: "اعتماد",
  edit: "تعديل",
  saveDraft: "حفظ المسودة",
  cancel: "إلغاء",
  editDraft: "تعديل المسودة",
  settingsSub: "النموذج والوضع وزميلك الذكي.",
  modelSection: "النموذج",
  provider: "المزود",
  modelLabel: "النموذج",
  modeLabel: "الوضع",
  live: "مباشر",
  demoMode: "الوضع التجريبي",
  notConnected: "غير متصل بعد",
  demoNote:
    "الوضع التجريبي — الردود تُنشأ محليًا على هذا الجهاز. أضف مفتاحك في قسم اتصال الذكاء الاصطناعي أدناه، أو اضبط META_API_KEY في البيئة. لا يُحفظ المفتاح في الكود أبدًا.",
  aiConnection: "اتصال الذكاء الاصطناعي",
  aiConnectionSub:
    "استخدم مفتاح Meta API الخاص بك للدردشة مع النموذج المباشر — دون أي إعداد خادم.",
  apiKey: "مفتاح API",
  apiKeyPlaceholder: "الصق مفتاح Meta API",
  showKey: "إظهار مفتاح API",
  hideKey: "إخفاء مفتاح API",
  refreshModels: "تحديث النماذج",
  loading: "جارٍ التحميل…",
  enterKeyFirst: "أدخل مفتاح API أولاً.",
  loadModelsError: "تعذّر تحميل النماذج — تحقق من المفتاح وحاول مجددًا.",
  modelId: "معرّف النموذج:",
  webSearch: "بحث الويب",
  webSearchSub: "اسمح للنموذج المباشر بالبحث في الويب وذكر مصادره.",
  thinkingLevel: "مستوى التفكير",
  thinkingSub: "إلى أي عمق يفكّر زميل قبل الإجابة.",
  thinkingMinimal: "أدنى",
  thinkingLow: "منخفض",
  thinkingMedium: "متوسط",
  thinkingHigh: "عالٍ",
  thinkingMinimalDesc: "الأسرع، إجابات أقصر.",
  thinkingLowDesc: "إجابات سريعة للأسئلة البسيطة.",
  thinkingMediumDesc: "توازن بين العمق والسرعة.",
  thinkingHighDesc: "أعمق تفكير، ردود أبطأ.",
  thinkingLabel: "التفكير:",
  save: "حفظ",
  removeKey: "إزالة المفتاح",
  savedWithKey: "تم الحفظ — ستستخدم المحادثات مفتاحك الآن.",
  savedNoKey: "تم الحفظ — لا يوجد مفتاح، ستظل المحادثات في الوضع التجريبي.",
  keyRemoved: "تمت إزالة المفتاح — عادت المحادثات إلى الوضع التجريبي.",
  activeModel: "النموذج النشط:",
  lastReply: "آخر رد:",
  liveReply: "مباشر",
  demoReply: "تجريبي",
  notTested: "لم يتم الاختبار بعد",
  keyNote:
    "يُحفظ مفتاحك في هذا المتصفح فقط ويُرسل إلى خادم هذا الموقع فقط لاستدعاء Meta API.",
  language: "اللغة",
  languageSub: "لغة الواجهة واتجاه القراءة.",
  english: "English",
  arabic: "العربية",
  historySection: "سجل المحادثات",
  historyNote:
    "تُحفظ المحادثات في هذا المتصفح فقط (localStorage). لا يمكن التراجع عن مسحها.",
  clearHistory: "مسح كل سجل المحادثات",
  cantReach: "تعذّر الوصول إلى خدمة المساعد. تحقق من اتصالك وحاول مجددًا.",
  errRateLimit: "طلبات كثيرة الآن. انتظر قليلًا، أو أضف مفتاح Meta API الخاص بك من الإعدادات.",
  working: "جارٍ العمل…",
  readAloud: "قراءة بصوت",
  stopReading: "إيقاف القراءة",
  adjustReply: "تعديل الرد",
  shorter: "أقصر",
  longer: "أطول",
  smarter: "أذكى",
  simpler: "أبسط",
  retry: "إعادة المحاولة",
  savedToMemory: "تم الحفظ في الذاكرة",
  forgotMemory: "تم الحذف من الذاكرة",
  tempChat: "محادثة مؤقتة",
  tempChatHint: "لن تُحفظ ولن تُستخدم في الذاكرة.",
  offlineBanner: "أنت غير متصل. ستُرسل الرسائل عند عودة الاتصال.",
  queued: "في انتظار الاتصال…",
  sourcesCount: "المصادر ({n})",
  onboardTitle: "اربط زميل لتبدأ",
  onboardStep1: "احصل على مفتاح API مجاني من Meta (dev.meta.ai).",
  onboardStep2: "افتح الإعدادات والصقه في «اتصال الذكاء الاصطناعي».",
  onboardStep3: "اسأل عن أي شيء: صور، ملفات، طقس، أخبار…",
  onboardCta: "افتح الإعدادات",
  toolsMenu: "الأدوات",
  takePhoto: "التقاط صورة",
  hintImage: "إنشاء صورة",
  hintSearch: "البحث في الويب",
  hintFile: "إنشاء ملف (PDF، Word، Excel، عرض)",
  hintStudy: "وضع المذاكرة",
  hintCode: "تشغيل كود / تحليل بيانات",
  hintVideo: "إنشاء فيديو",
  removeHint: "إزالة الأداة",
  needKeyReply: "يحتاج زميل إلى مفتاح Meta API ليرد. افتح الإعدادات ← اتصال الذكاء الاصطناعي والصق مفتاحك، ثم أعد السؤال.",
  searchChats: "ابحث في المحادثات",
  library: "المعرض",
  projects: "المشاريع",
  noSearchResults: "لا توجد محادثات مطابقة.",
  pinned: "مثبّتة",
  today: "اليوم",
  yesterday: "أمس",
  previous7: "آخر 7 أيام",
  older: "أقدم",
  rename: "إعادة تسمية",
  chatOptions: "خيارات المحادثة",
  pin: "تثبيت",
  unpin: "إلغاء التثبيت",
  hideSidebar: "إخفاء الشريط الجانبي",
  showSidebar: "إظهار الشريط الجانبي",
  suggestions: "اقتراحات",
  errTooLarge: "المحادثة أكبر من الحجم المسموح للإرسال. ابدأ محادثة جديدة أو احذف بعض المرفقات.",
  memorySection: "الذاكرة",
  memoryNote: "يتذكّر زميل المعلومات المفيدة التي تشاركها (الاسم، العمل، التفضيلات) ليساعدك في المحادثات القادمة. محفوظة في هذا المتصفح فقط حاليًا.",
  memoryEmpty: "لا يوجد شيء محفوظ بعد. قل «افتكر إن…» في أي محادثة.",
  memoryDelete: "حذف من الذاكرة",
  creatingVideo: "جارٍ إنشاء الفيديو…",
  videoUnavailable: "انتهت صلاحية الفيديو (يُحفظ 30 يومًا)",
  voiceInput: "إدخال صوتي",
  voiceStop: "إيقاف الاستماع",
  listening: "جارٍ الاستماع…",
  plan: "الخطة",
  fileReading: "جارٍ القراءة…",
  fileRead: "تمت القراءة",
  fileNotRead: "تعذّرت القراءة — الاسم فقط",
  fileTooLarge: "يمكن قراءة الملفات حتى 4 ميجابايت.",
  fileUnreadable: "تعذّرت قراءة هذا الملف.",
  creatingImage: "جارٍ إنشاء الصورة…",
  viewImage: "عرض الصورة",
  imageViewer: "عارض الصور",
  imageUnavailable: "انتهت صلاحية الصورة (تُحفظ 30 يومًا)",
  errInvalidKey: "تم رفض مفتاح Meta API. راجعه من الإعدادات.",
  errModel: "النموذج المختار غير متاح لمفتاحك. اختر نموذجًا آخر من الإعدادات.",
  noReply: "تعذّر إنشاء رد. حاول مجددًا.",
  stop: "إيقاف",
  stopGeneration: "إيقاف التوليد",
  copy: "نسخ",
  copied: "تم النسخ",
  regenerate: "إعادة توليد",
  like: "رد جيد",
  dislike: "رد سيئ",
  editMessage: "تعديل الرسالة",
  saveEdit: "حفظ",
  jumpToLatest: "الانتقال إلى الأحدث",
  attachFile: "إرفاق ملف أو صورة",
  removeAttachment: "إزالة المرفق",
  copyCode: "نسخ الكود",
  codeCopied: "تم نسخ الكود",
  theme: "المظهر",
  themeSub: "فاتح أو أسود معكوس — نفس الهوية بالأبيض والأسود.",
  themeLight: "فاتح",
  themeDark: "داكن",
};

export type DictKey = keyof typeof EN;

export function t(lang: UILang, key: DictKey): string {
  const dict = lang === "ar" ? AR : EN;
  return dict[key] ?? EN[key] ?? key;
}

/** Time-aware greeting for the empty state, in the UI language. */
export function greeting(lang: UILang, now = new Date()): string {
  const hour = now.getHours();
  if (hour < 12) return t(lang, "greetingMorning");
  if (hour < 18) return t(lang, "greetingAfternoon");
  return t(lang, "greetingEvening");
}

/** Localized relative time, e.g. "5 minutes ago" / "منذ 5 دقائق". */
export function timeAgo(ts: number, lang: UILang): string {
  const diff = Math.max(0, Date.now() - ts);
  const minutes = Math.floor(diff / 60_000);
  if (lang === "ar") {
    if (minutes < 1) return "الآن";
    if (minutes < 60) return minutes === 1 ? "منذ دقيقة" : `منذ ${minutes} دقائق`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours === 1 ? "منذ ساعة" : `منذ ${hours} ساعات`;
    const days = Math.floor(hours / 24);
    return days === 1 ? "منذ يوم" : `منذ ${days} أيام`;
  }
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function taskProgressLine(
  lang: UILang,
  progress: number,
  done: number,
  total: number,
): string {
  return lang === "ar"
    ? `مكتمل بنسبة ${progress}% · ${done} من ${total} خطوات`
    : `${progress}% complete · ${done} of ${total} steps done`;
}

export function startedText(lang: UILang, ts: number): string {
  return lang === "ar" ? `بدأت ${timeAgo(ts, lang)}` : `Started ${timeAgo(ts, lang)}`;
}
