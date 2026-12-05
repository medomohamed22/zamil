import { isArabicText } from "../i18n";
import type { AgentReply } from "./meta";

const DRAFT_WORDS_EN = ["draft", "reply", "email", "write", "apolog", "client", "letter", "message to"];
const DRAFT_WORDS_AR = ["مسودة", "رسالة", "بريد", "إيميل", "ايميل", "اعتذار", "اكتب", "صياغة"];

const IDENTITY_RE =
  /who are you|what are you|your name|من انت|من أنت|مين انت|ما اسمك|عرف نفسك|عرف بنفسك/i;
const GREETING_RE = /^(hi|hello|hey|good morning|good evening|good afternoon|سلام|مرحبا|مرحباً|أهلا|اهلا|صباح|مساء)\b/i;

const DOC_RE =
  /\b(pdf|pptx?|docx?|xlsx?|powerpoint|spreadsheet|excel|word)\b|ملف|بي دي اف|باوربوينت|عرض تقديمي|وورد|إكسل|اكسل|جدول بيانات|مستند وورد/i;

/** True when the user is asking for a file to be created (PDF/Word/Excel/PowerPoint). */
export function isDocumentRequest(text: string): boolean {
  return DOC_RE.test(text);
}

/**
 * Demo-mode reply for document requests: creating real files needs the live
 * model (function calling), so it explains — in the message language — that
 * a Meta key is needed in Settings. It never pretends a file was created.
 */
export function documentDemoReply(ar: boolean): AgentReply {
  return {
    text: ar
      ? "أقدر أعمل لك الملف ده — بس إنشاء ملفات PDF و Word و Excel و PowerPoint بيحتاج النموذج المباشر.\n\n**عشان تشغّلها:**\n- افتح الإعدادات ← اتصال الذكاء الاصطناعي\n- الصق مفتاح Meta API بتاعك واحفظه\n- بعدها اطلب الملف تاني وهينزل لك زر تنزيل في الشات"
      : "I can create that file for you — but making real PDF, Word, Excel and PowerPoint files needs the live model.\n\n**To enable it:**\n- Open Settings → AI Connection\n- Paste your Meta API key and save it\n- Then ask for the file again and a download button will appear in the chat",
  };
}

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

  if (isDocumentRequest(userText)) return documentDemoReply(ar);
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
      ? "أنا زميل، مساعدك الشخصي وزميلك في الشغل.\n\n**أقدر أساعدك في:**\n- كتابة وتنظيم الإيميلات والرسائل\n- البحث والتلخيص\n- الكتابة والتخطيط وتنظيم يومك\n- شرح أي موضوع ببساطة\n- الترجمة والمساعدة في الكود\n\nقولي محتاج إيه؟"
      : "I'm Zamil, your personal AI assistant and teammate.\n\n**I can help you with:**\n- Writing and organizing emails and messages\n- Research and summarizing\n- Writing, planning and organizing your day\n- Explaining any topic simply\n- Translating and helping with code\n\nWhat do you need?",
  };
}

function greetingReply(ar: boolean): AgentReply {
  return {
    text: ar
      ? "أهلًا بيك! أنا زميل، جاهز أساعدك.\n\n**ممكن أعمل لك:**\n- أشرح لك أي موضوع ببساطة\n- أكتب لك مسودة أو بريد\n- ألخّص لك أخبار أو مقال\n- أخطط معك ليومك\n\nتحب نبدأ بإيه؟"
      : "Hi! I'm Zamil, ready to help.\n\n**I can:**\n- Explain any topic simply\n- Draft an email or message for you\n- Summarize news or an article\n- Plan your day with you\n\nWhat should we start with?",
  };
}

function checklistFor(ar: boolean): AgentReply {
  return ar
    ? {
        text: "تمام، شغال عليها.\n\n**خطة التنفيذ:**\n- جمع المعلومات المطلوبة\n- تحليل النتائج\n- تجهيز ملخص منظم\n- مراجعة النتيجة النهائية",
        checklist: [
          { label: "جمع المعلومات المطلوبة", status: "completed" },
          { label: "تحليل النتائج", status: "in-progress" },
          { label: "تجهيز الملخص", status: "pending" },
          { label: "مراجعة النتيجة النهائية", status: "pending" },
        ],
      }
    : {
        text: "Got it — I'm on it.\n\n**The plan:**\n- Collect the information needed\n- Analyze the results\n- Prepare an organized summary\n- Review the final result",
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
