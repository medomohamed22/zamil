import { isArabicText } from "@/lib/i18n";
import type { AgentReply } from "./types";

/**
 * Reply used when no Meta API key is available (no user key and no server
 * key). It never pretends to answer: it says plainly what is missing and
 * how to fix it, in the language of the user's message.
 */
export function generateLocalDemo(userText: string): AgentReply {
  const ar = isArabicText(userText) || userText.trim() === "";
  return {
    text: ar
      ? "يحتاج زميل إلى مفتاح **Meta API** ليرد عليك.\n\n1. افتح **الإعدادات** ← اتصال الذكاء الاصطناعي\n2. الصق مفتاحك واحفظه (يبقى في متصفحك فقط)\n3. أعد إرسال سؤالك\n\nبعدها أقدر أبحث في الويب، وأرسم الصور، وأصنع ملفات PDF و Word و Excel، وغير ذلك."
      : "Zamil needs a **Meta API key** to answer.\n\n1. Open **Settings** → AI connection\n2. Paste your key and save it (it stays in this browser only)\n3. Send your question again\n\nThen I can search the web, draw images, make PDF, Word and Excel files, and more.",
  };
}
