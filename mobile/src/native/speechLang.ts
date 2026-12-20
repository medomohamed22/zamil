import { voiceLang } from "./speech";

/** Language to read a reply in: Arabic text → the Arabic voice language, otherwise English. */
export function detectSpeechLangCode(text: string): string {
  const s = text.slice(0, 400);
  if (/[\u0600-\u06FF]/.test(s)) {
    const v = voiceLang();
    return v.startsWith("ar") ? v : "ar-EG";
  }
  if (/[\u0400-\u04FF]/.test(s)) return "ru-RU";
  if (/[çğışöü]/i.test(s)) return "tr-TR";
  return voiceLang().startsWith("ar") ? "en-US" : voiceLang();
}
