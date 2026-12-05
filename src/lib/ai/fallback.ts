import { isArabicText } from "../i18n";
import type { AgentReply } from "./meta";

const DRAFT_WORDS_EN = ["draft", "reply", "email", "write", "apolog", "client", "letter", "message to"];
const DRAFT_WORDS_AR = ["مسودة", "رسالة", "بريد", "إيميل", "ايميل", "اعتذار", "اكتب", "صياغة"];

const IDENTITY_RE =
  /who are you|what are you|your name|من انت|من أنت|مين انت|ما اسمك|عرف نفسك|عرف بنفسك/i;
const GREETING_RE = /^(hi|hello|hey|good morning|good evening|good afternoon|سلام|مرحبا|مرحباً|أهلا|اهلا|صباح|مساء)\b/i;

/**
 * Deterministic local demo generator.
 * Used when no Meta API key is configured, or when the live call fails.
 * The reply follows the language of the user's message: Arabic script in →
 * Arabic out, otherwise English. It never pretends to be live, and it always
 * answers as Zamil — one AI teammate, never a per-topic bot.
 */
export function generateLocalDemo(userText: string): AgentReply {
  const ar = isArabicText(userText);
  const lower = userText.toLowerCase();

  if (IDENTITY_RE.test(userText)) return identityReply(ar);
  if (GREETING_RE.test(userText.trim())) return greetingReply(ar);

  const wantsDraft =
    DRAFT_WORDS_EN.some((w) => lower.includes(w)) || DRAFT_WORDS_AR.some((w) => userText.includes(w));
  if (wantsDraft) return draftFor(ar, userText);
  return checklistFor(ar);
}

function identityReply(ar: boolean): AgentReply {
  return {
    text: ar
      ? "أنا زميل، مساعدك الذكي وزميلك في الشغل. أقدر أساعدك في الكتابة والتخطيط والتحليل والبحث وكتابة المسودات والرسائل، وتقسيم أي مهمة إلى خطوات واضحة. قولي محتاج إيه؟"
      : "I'm Zamil, your AI teammate. I can help with writing, planning, analysis, research, drafting emails and replies, and breaking any task into clear steps. What do you need?",
  };
}

function greetingReply(ar: boolean): AgentReply {
  return {
    text: ar
      ? "أهلًا بيك! أنا زميل، جاهز أساعدك. ممكن أشرح لك موضوع، أكتب لك مسودة أو بريد، ألخّص أخبار، أو أخطط معك ليومك. تحب نبدأ بإيه؟"
      : "Hi! I'm Zamil, ready to help. I can explain a topic, draft an email, summarize the news, or plan your day with you. What should we start with?",
  };
}

function checklistFor(ar: boolean): AgentReply {
  return ar
    ? {
        text: "تمام، شغال عليها — دي خطة التنفيذ:",
        checklist: [
          { label: "جمع المعلومات المطلوبة", status: "completed" },
          { label: "تحليل النتائج", status: "in-progress" },
          { label: "تجهيز الملخص", status: "pending" },
          { label: "مراجعة النتيجة النهائية", status: "pending" },
        ],
      }
    : {
        text: "Got it — I'm on it. Here's the plan:",
        checklist: [
          { label: "Collect the information needed", status: "completed" },
          { label: "Analyze the results", status: "in-progress" },
          { label: "Prepare the summary", status: "pending" },
          { label: "Review the final result", status: "pending" },
        ],
      };
}

function draftFor(ar: boolean, userText: string): AgentReply {
  const topic = userText.length > 80 ? `${userText.slice(0, 77)}…` : userText;
  return ar
    ? {
        text: "دي مسودة جاهزة ليك:",
        draft: {
          subject: "مسودة رد",
          body:
            "السيد/ة [اسم العميل]،\n\nتحية طيبة وبعد،\n\nشكرًا لرسالتك. نحن نعمل على طلبك حاليًا وسنشاركك التفاصيل الكاملة قريبًا.\n\nالموضوع: " +
            topic +
            "\n\nإذا كان لديك أي ملاحظة إضافية، يسعدنا أن نسمعها.\n\nمع أطيب التحيات،\nفريق زميل",
        },
      }
    : {
        text: "Here's a draft reply for you:",
        draft: {
          subject: "Draft reply",
          body:
            "Hi [Client Name],\n\nThank you for your message. We're working on your request and will share the full details shortly.\n\nTopic: " +
            topic +
            "\n\nIf there's anything else you'd like us to cover, just let us know.\n\nBest regards,\nThe Zamil Team",
        },
      };
}
