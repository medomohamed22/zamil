/**
 * First visit: one question ("what will you use Zamil for?"), then examples that
 * start a chat in one tap. Shared by the website and the app. Every example
 * works in the free trial: no search, pictures or files needed.
 */
import { templates, type AssistantIcon, type AssistantRow } from "@/lib/assistants";
import type { UILang } from "@/lib/i18n";

export const GOAL_IDS = ["work", "study", "marketing", "writing", "contracts", "everyday"] as const;
export type GoalId = (typeof GOAL_IDS)[number];

interface Goal {
  id: GoalId;
  icon: AssistantIcon;
  /** English name of the ready-made assistant that fits (none for everyday life). */
  assistant?: string;
  title: Record<UILang, string>;
  examples: Record<UILang, [string, string, string]>;
}

export const GOALS: Goal[] = [
  {
    id: "work",
    icon: "list",
    assistant: "Accountant",
    title: { en: "Work & accounts", ar: "شغل وحسابات" },
    examples: {
      en: ["Split a 12,000 monthly income into a simple budget", "I bought for 4,500 and sold for 6,200: what is my profit margin?", "Write a short message asking a client to pay a late invoice"],
      ar: ["قسّم دخل 12000 جنيه في الشهر على ميزانية بسيطة", "اشتريت بـ 4500 وبعت بـ 6200، هامش الربح كام؟", "اكتب رسالة قصيرة لعميل اتأخر في دفع فاتورة"],
    },
  },
  {
    id: "study",
    icon: "graduation",
    assistant: "Teacher",
    title: { en: "Studying", ar: "مذاكرة" },
    examples: {
      en: ["Explain percentages simply, with a solved example", "Give me 3 quick questions on English tenses", "Make a study plan for an exam in 7 days"],
      ar: ["اشرحلي النسبة المئوية ببساطة مع مثال محلول", "اسألني 3 أسئلة سريعة على أزمنة الإنجليزي", "اعملي خطة مذاكرة لامتحان بعد 7 أيام"],
    },
  },
  {
    id: "marketing",
    icon: "globe",
    assistant: "Marketer",
    title: { en: "Marketing", ar: "تسويق ومحتوى" },
    examples: {
      en: ["Write a Facebook text that sells home-made cakes", "5 ideas to sell more in a clothes shop this week", "Suggest 5 names for a new coffee shop"],
      ar: ["اكتب كلام يبيع حلويات بيتي على فيسبوك", "5 أفكار تزوّد مبيعات محل ملابس الأسبوع ده", "اقترح 5 أسماء لكافيه جديد"],
    },
  },
  {
    id: "writing",
    icon: "pen",
    assistant: "Writer & editor",
    title: { en: "Writing", ar: "كتابة وتصحيح" },
    examples: {
      en: ["Write a polite email asking for a day off", "Make this formal: “I can't come tomorrow, something came up”", "Write a warm thank-you message to a teacher"],
      ar: ["اكتب إيميل مهذب لطلب إجازة يوم", "خلّي الجملة دي رسمية: «مش هقدر آجي بكرة عندي ظرف»", "اكتب رسالة شكر رقيقة لمدرس"],
    },
  },
  {
    id: "contracts",
    icon: "book",
    assistant: "Legal helper",
    title: { en: "Contracts & papers", ar: "عقود وأوراق" },
    examples: {
      en: ["What should I check before signing a rental contract?", "Explain “penalty clause” in simple words", "What questions should I ask before a job contract?"],
      ar: ["أراجع إيه قبل ما أمضي عقد إيجار؟", "اشرحلي «الشرط الجزائي» بكلام بسيط", "أسأل عن إيه قبل ما أمضي عقد شغل؟"],
    },
  },
  {
    id: "everyday",
    icon: "heart",
    title: { en: "Everyday life", ar: "حياتي اليومية" },
    examples: {
      en: ["I have eggs, potatoes and tomatoes: what can I cook?", "Suggest a gift for my mother under 500", "Translate “where is the nearest pharmacy?” into French"],
      ar: ["عندي بيض وبطاطس وطماطم، أطبخ إيه؟", "اقترح هدية لأمي في حدود 500 جنيه", "ترجم للفرنساوي: «فين أقرب صيدلية؟»"],
    },
  },
];

/** The ready-made assistant for a goal, in the user's language. */
export function goalAssistant(id: GoalId, lang: UILang): Omit<AssistantRow, "id" | "skills" | "file_ids"> | null {
  const name = GOALS.find((g) => g.id === id)?.assistant;
  const i = templates("en").findIndex((t) => t.name === name);
  return i < 0 ? null : templates(lang)[i];
}

export const WELCOME_TEXT = {
  en: {
    hello: "Welcome",
    ask: "What will you use Zamil for most?",
    hint: "So we can start with something useful. You can ask about anything later.",
    skip: "Skip",
    try: "Tap one to start",
    own: "Or write your own message below.",
    back: "Change",
    assistant: "{n}: an assistant for this",
    add: "Add and start",
    adding: "Adding…",
    paid: "Specialised assistants are part of the paid passes.",
    plans: "See plans",
    failed: "Couldn't add it. Please try again.",
  },
  ar: {
    hello: "أهلًا",
    ask: "هتستخدم زميل في إيه أكتر؟",
    hint: "عشان نبدأ بحاجة تفيدك. وتقدر تسأل في أي حاجة بعد كده.",
    skip: "تخطّي",
    try: "اضغط على واحد وابدأ",
    own: "أو اكتب رسالتك تحت.",
    back: "تغيير",
    assistant: "«{n}»: مساعد متخصص في ده",
    add: "أضفه وابدأ",
    adding: "جارٍ الإضافة…",
    paid: "المساعدون المتخصصون متاحون في الباقات المدفوعة.",
    plans: "عرض الباقات",
    failed: "تعذّرت الإضافة. حاول مرة أخرى.",
  },
} as const;

/** Per account, so a second person on the same phone gets asked too. */
export const welcomeKey = (uid: string) => `zamil-welcome:${uid}`;
