/** The words of "What was wrong with this reply?", for the website and the app. */
export const FEEDBACK = {
  en: {
    title: "What was wrong?",
    reasons: [["wrong", "Wrong information"], ["not_done", "Didn't do what I asked"], ["style", "Language or style"], ["file", "Problem in a file or picture"], ["slow", "Too slow"], ["other", "Something else"]],
    comment: "Tell us more (optional)",
    share: "Attach my message and this reply",
    shareNote: "So the Zamil team can fix it. Emails, phone numbers and link details are removed first; remove other private details yourself or leave this off. Kept 90 days.",
    send: "Send",
    sending: "Sending…",
    thanks: "Thank you. This helps Zamil improve.",
    error: "It wasn't sent. Try again.",
    close: "Close",
  },
  ar: {
    title: "إيه المشكلة في الرد؟",
    reasons: [["wrong", "معلومة غلط"], ["not_done", "ما نفّذش طلبي"], ["style", "اللغة أو الأسلوب"], ["file", "مشكلة في ملف أو صورة"], ["slow", "بطيء"], ["other", "حاجة تانية"]],
    comment: "احكيلنا أكتر (اختياري)",
    share: "أرفق رسالتي وهذا الرد",
    shareNote: "عشان فريق زميل يصلّح المشكلة. بنمسح الإيميلات والأرقام وتفاصيل الروابط أولًا. لو فيها تفاصيل خاصة تانية سيبها مقفولة. بتتحفظ 90 يوم.",
    send: "إرسال",
    sending: "جارٍ الإرسال…",
    thanks: "شكرًا، ده بيساعد زميل يتحسن.",
    error: "ما اتبعتش. حاول مرة تانية.",
    close: "إغلاق",
  },
} as const;

/** The reply as the person saw it: a draft is part of it. */
export const replyText = (m: { text?: string; draft?: { subject: string; body: string } }) => [m.draft?.subject, m.draft?.body, m.text].filter(Boolean).join("\n\n");
