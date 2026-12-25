import { LANG_COOKIE } from "@/lib/firstPageLang";
import { LANG_STORAGE_KEY, type UILang } from "@/lib/i18n";

/** Keep the chosen language for the app (localStorage) and for the first page (cookie). */
export function saveLang(lang: UILang) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
    document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    // Storage blocked: the choice lasts for this visit.
  }
}
