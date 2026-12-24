import { create } from "zustand";
import { getLocales } from "expo-localization";
import { I18nManager } from "react-native";
import { t as webT, textDir, isArabicText, type DictKey, type UILang } from "@/lib/i18n";
import { kv } from "./kv";

export { textDir, isArabicText, type UILang };

/**
 * textAlign for a text's own direction. On Android "left" and "right" mean the start and
 * end of the *layout*, so in an Arabic layout they are swapped (text inputs are not).
 */
export const alignFor = (dir: "rtl" | "ltr", layoutRtl = I18nManager.isRTL): "left" | "right" => ((dir === "rtl") === layoutRtl ? "left" : "right");

/** App-only strings (everything else comes from the website's dictionary). */
const APP = {
  en: {
    signInTitle: "Sign in to start",
    signInBody: "Sign in with your Pi account to chat, make images and files, and keep your chats on all your devices.",
    signInPi: "Sign in with Pi",
    signingIn: "Signing in…",
    signInFailed: "Sign-in didn't complete. Please try again.",
    fileReadLimit: "You've sent many files. Please try again in a while.",
    fileOffline: "Couldn't upload the file. Check your connection.",
    noLocation: "Couldn't get your location. Turn on location and allow it for Zamil, or write your area.",
    offline: "You're offline. Your message will be sent when you're back online.",
    lockTitle: "Zamil is locked",
    unlock: "Unlock",
    settingsApp: "App",
    notifications: "Notifications",
    notificationsHint: "Replies, approvals, plan reminders",
    biometricLock: "Lock with fingerprint",
    biometricHint: "Ask for your fingerprint or face when Zamil opens",
    blockScreenshots: "Block screenshots",
    blockScreenshotsHint: "Hide chats from screenshots and the app switcher",
    hapticsOn: "Haptic feedback",
    voiceLanguage: "Voice language",
    storage: "Storage",
    clearCache: "Clear image & file cache",
    cacheCleared: "Cache cleared",
    version: "Version",
    updateAvailable: "A new version of Zamil is available",
    updateRequired: "Please update Zamil to keep using it",
    update: "Update",
    saved: "Saved",
    savedToGallery: "Saved to your gallery",
    savedToDownloads: "Saved",
    downloadFailed: "Couldn't save the file",
    openFile: "Open",
    share: "Share",
    save: "Save",
    regenerate: "Try again",
    edit: "Edit",
    like: "Good reply",
    dislike: "Bad reply",
    approvalWaiting: "Waiting for your approval",
    approved: "Approved — done",
    denied: "Rejected",
    approvalFailed: "The action failed",
    approvalExpired: "This approval expired",
    memorySaved: "Saved to memory",
    memoryForgot: "Removed from memory",
    stop: "Stop",
    send: "Send",
    attach: "Attach",
    voiceMode: "Talk with Zamil",
    message: "Message Zamil",
    newChat: "New chat",
    menu: "Menu",
    termsPrefix: "By continuing you agree to the",
    terms: "Terms of service",
    privacy: "Privacy policy",
    copy: "Copy",
    copied: "Copied",
    retry: "Retry",
    micPermission: "Zamil needs the microphone to hear you. Allow it in Settings.",
    cameraPermission: "Zamil needs the camera to take a photo. Allow it in Settings.",
    notifPermissionTitle: "Get notified when Zamil finishes?",
    notifPermissionBody: "Zamil can tell you when a long reply is ready or an action needs your approval.",
    allow: "Allow",
    notNow: "Not now",
    openSettings: "Open settings",
    buyInPiBrowser: "Plans are bought with Pi in the Pi Browser. We'll open it for you — come back here when you're done.",
    continue: "Continue",
    cancel: "Cancel",
    theme: "Appearance",
    themeSystem: "System",
    themeLight: "Light",
    themeDark: "Dark",
    language: "Language",
    account: "Account",
    signOut: "Sign out",
    signOutConfirm: "Sign out of Zamil on this phone?",
    deleteChat: "Delete chat",
    deleteChatConfirm: "Delete this chat? This can't be undone.",
    rename: "Rename",
    pin: "Pin",
    unpin: "Unpin",
    searchChats: "Search chats",
    noChats: "No chats yet",
    today: "Today",
    yesterday: "Yesterday",
    previous7: "Previous 7 days",
    older: "Older",
    pinned: "Pinned",
    takePhoto: "Take a photo",
    choosePhoto: "Photos",
    chooseFile: "Files",
    listening: "Listening…",
    tapToTalk: "Tap to talk",
    thinking: "Thinking…",
    speaking: "Speaking…",
    voiceUnavailable: "Voice input isn't available on this phone.",
  },
  ar: {
    signInTitle: "سجّل الدخول للبدء",
    signInBody: "سجّل الدخول بحساب Pi لتتحدث مع زميل وتصنع الصور والملفات وتحتفظ بمحادثاتك على كل أجهزتك.",
    signInPi: "تسجيل الدخول بـ Pi",
    signingIn: "جارٍ تسجيل الدخول…",
    signInFailed: "لم يكتمل تسجيل الدخول. حاول مرة أخرى.",
    fileReadLimit: "أرسلت ملفات كثيرة. حاول مرة أخرى بعد قليل.",
    noLocation: "تعذّر تحديد موقعك. فعّل الموقع واسمح به لزميل، أو اكتب اسم منطقتك.",
    fileOffline: "تعذّر رفع الملف. تحقق من الاتصال.",
    offline: "أنت غير متصل. سيتم إرسال رسالتك عند عودة الاتصال.",
    lockTitle: "زميل مقفل",
    unlock: "فتح",
    settingsApp: "التطبيق",
    notifications: "الإشعارات",
    notificationsHint: "الردود، الموافقات، تذكير الباقة",
    biometricLock: "القفل بالبصمة",
    biometricHint: "اطلب البصمة أو الوجه عند فتح زميل",
    blockScreenshots: "منع لقطات الشاشة",
    blockScreenshotsHint: "إخفاء المحادثات من لقطات الشاشة وقائمة التطبيقات",
    hapticsOn: "الاهتزاز الخفيف",
    voiceLanguage: "لغة الصوت",
    storage: "التخزين",
    clearCache: "مسح ذاكرة الصور والملفات",
    cacheCleared: "تم المسح",
    version: "الإصدار",
    updateAvailable: "يتوفر إصدار جديد من زميل",
    updateRequired: "يرجى تحديث زميل لمواصلة الاستخدام",
    update: "تحديث",
    saved: "تم الحفظ",
    savedToGallery: "تم الحفظ في المعرض",
    savedToDownloads: "تم الحفظ",
    downloadFailed: "تعذّر حفظ الملف",
    openFile: "فتح",
    share: "مشاركة",
    save: "حفظ",
    regenerate: "حاول مرة أخرى",
    edit: "تعديل",
    like: "رد جيد",
    dislike: "رد سيئ",
    approvalWaiting: "بانتظار موافقتك",
    approved: "تمت الموافقة والتنفيذ",
    denied: "تم الرفض",
    approvalFailed: "فشلت العملية",
    approvalExpired: "انتهت صلاحية الموافقة",
    memorySaved: "تم الحفظ في الذاكرة",
    memoryForgot: "تم الحذف من الذاكرة",
    stop: "إيقاف",
    send: "إرسال",
    attach: "إرفاق",
    voiceMode: "تحدث مع زميل",
    message: "اكتب لزميل",
    newChat: "محادثة جديدة",
    menu: "القائمة",
    termsPrefix: "بالمتابعة فإنك توافق على",
    terms: "شروط الخدمة",
    privacy: "سياسة الخصوصية",
    copy: "نسخ",
    copied: "تم النسخ",
    retry: "إعادة المحاولة",
    micPermission: "يحتاج زميل إلى الميكروفون ليسمعك. اسمح به من الإعدادات.",
    cameraPermission: "يحتاج زميل إلى الكاميرا لالتقاط صورة. اسمح بها من الإعدادات.",
    notifPermissionTitle: "تريد إشعارًا عندما ينتهي زميل؟",
    notifPermissionBody: "يمكن لزميل أن يخبرك عندما يجهز رد طويل أو تحتاج عملية إلى موافقتك.",
    allow: "سماح",
    notNow: "ليس الآن",
    openSettings: "فتح الإعدادات",
    buyInPiBrowser: "تُشترى الباقات بـ Pi من متصفح Pi. سنفتحه لك، ثم ارجع إلى هنا عند الانتهاء.",
    continue: "متابعة",
    cancel: "إلغاء",
    theme: "المظهر",
    themeSystem: "حسب النظام",
    themeLight: "فاتح",
    themeDark: "داكن",
    language: "اللغة",
    account: "الحساب",
    signOut: "تسجيل الخروج",
    signOutConfirm: "تسجيل الخروج من زميل على هذا الهاتف؟",
    deleteChat: "حذف المحادثة",
    deleteChatConfirm: "حذف هذه المحادثة؟ لا يمكن التراجع.",
    rename: "إعادة تسمية",
    pin: "تثبيت",
    unpin: "إلغاء التثبيت",
    searchChats: "ابحث في المحادثات",
    noChats: "لا توجد محادثات بعد",
    today: "اليوم",
    yesterday: "أمس",
    previous7: "آخر 7 أيام",
    older: "أقدم",
    pinned: "المثبتة",
    takePhoto: "التقط صورة",
    choosePhoto: "الصور",
    chooseFile: "الملفات",
    listening: "أستمع…",
    tapToTalk: "اضغط للتحدث",
    thinking: "أفكر…",
    speaking: "أتحدث…",
    voiceUnavailable: "الإدخال الصوتي غير متاح على هذا الهاتف.",
  },
} as const;
export type AppKey = keyof (typeof APP)["en"];

const initial: UILang = ((): UILang => {
  const saved = kv.get("zamil-ui-lang");
  if (saved === "ar" || saved === "en") return saved;
  return getLocales()[0]?.languageCode === "ar" ? "ar" : "en";
})();

interface LangState {
  lang: UILang;
  setLang: (l: UILang) => void;
}
export const useLangStore = create<LangState>((set) => ({
  lang: initial,
  setLang: (lang) => {
    kv.set("zamil-ui-lang", lang);
    set({ lang });
  },
}));

// The layout direction follows the UI language. Android applies it at the
// next start, so the app reloads when the language changes (see Settings).
I18nManager.allowRTL(true);
if (I18nManager.isRTL !== (initial === "ar")) I18nManager.forceRTL(initial === "ar");

export function useLang(): UILang {
  return useLangStore((s) => s.lang);
}

/** UI string: app-only first, then the website's dictionary. */
export function tr(lang: UILang, key: AppKey | DictKey): string {
  const own = (APP[lang] as Record<string, string>)[key];
  if (own !== undefined) return own;
  return webT(lang, key as DictKey);
}

export function useT() {
  const lang = useLang();
  return (key: AppKey | DictKey) => tr(lang, key);
}
