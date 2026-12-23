import { useRef, useState } from "react";
import { Platform } from "react-native";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { kv } from "~/lib/kv";
import { useLangStore } from "~/lib/i18n";

/** Voice language: follows the UI language unless set in Settings (Egyptian Arabic by default for Arabic). */
export function voiceLang(): string {
  const saved = kv.get("zamil-voice-lang");
  if (saved) return saved;
  return useLangStore.getState().lang === "ar" ? "ar-EG" : "en-US";
}

export const VOICE_LANGS = [
  { code: "ar-EG", label: "العربية (مصر)" },
  { code: "ar-SA", label: "العربية (السعودية)" },
  { code: "ar-AE", label: "العربية (الإمارات)" },
  { code: "ar-MA", label: "العربية (المغرب)" },
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "fr-FR", label: "Français" },
  { code: "es-ES", label: "Español" },
  { code: "tr-TR", label: "Türkçe" },
  { code: "de-DE", label: "Deutsch" },
];

/**
 * Phones differ in which speech service works, and some reject a language
 * outright. So several setups are tried in order until one hears something, and
 * that one is remembered: the phone's own default first, then Google's
 * services, then the same with a plainer language code.
 */
function setups(): { service?: string; lang: string }[] {
  let services: string[] = [];
  try {
    const list = ExpoSpeechRecognitionModule.getSpeechRecognitionServices();
    services = ["com.google.android.googlequicksearchbox", "com.google.android.as", "com.google.android.tts", "com.samsung.android.bixby.agent"].filter((p) => list.includes(p));
  } catch {
    // Only the default service then.
  }
  const lang = voiceLang();
  const langs = [lang, ...(lang.startsWith("ar") ? ["ar-SA", "ar-AE", "ar"] : [lang.split("-")[0]])].filter((l, i, all) => all.indexOf(l) === i);
  return langs.flatMap((l) => [undefined, ...services].map((service) => ({ ...(service ? { service } : {}), lang: l })));
}

const SETUP_KEY = "zamil-voice-setup";
let attempt = 0;

/** Position to start from: the setup that worked last time for this language. */
export function resetSetups() {
  attempt = 0;
  const saved = kv.get(SETUP_KEY);
  if (saved) attempt = Math.max(0, setups().findIndex((x) => `${voiceLang()}|${x.service ?? ""}|${x.lang}` === saved));
}

/** After an error that another service or language could fix: move on. False when all were tried. */
export function nextSetup(code: string): boolean {
  if (!["service-not-allowed", "language-not-supported", "client", "audio-capture"].includes(code)) return false;
  const saved = kv.get(SETUP_KEY);
  if (saved) {
    // What worked before no longer does: start over from the top.
    kv.remove(SETUP_KEY);
    attempt = 0;
    return true;
  }
  if (attempt + 1 >= setups().length) return false;
  attempt += 1;
  return true;
}

/** The current setup heard speech: use it first from now on. */
export function keepSetup() {
  const x = setups()[attempt];
  if (x) kv.set(SETUP_KEY, `${voiceLang()}|${x.service ?? ""}|${x.lang}`);
}

/** Options for Android's recognizer (continuous mode needs Android 13+). */
export function recognizerOptions(continuous: boolean) {
  const x = setups()[attempt] ?? { lang: voiceLang() };
  const v = typeof Platform.Version === "number" ? Platform.Version : Number(Platform.Version);
  return {
    lang: x.lang,
    interimResults: true,
    continuous: continuous && v >= 33,
    addsPunctuation: true,
    ...(x.service ? { androidRecognitionServicePackage: x.service } : {}),
  };
}

/** A sentence for each recognizer error (shown to the user). */
export function speechErrorText(code: string, lang: "ar" | "en"): string | null {
  const ar = lang === "ar";
  switch (code) {
    case "no-speech":
    case "aborted":
    case "speech-timeout":
      return null;
    case "not-allowed":
      return ar ? "اسمح لزميل باستخدام الميكروفون من إعدادات الهاتف." : "Allow Zamil to use the microphone in your phone's settings.";
    case "service-not-allowed":
      return ar
        ? "خدمة الصوت على هاتفك لا تملك إذن الميكروفون. اسمح به لتطبيق Google من إعدادات الهاتف ← التطبيقات ← Google ← الأذونات."
        : "Your phone's speech service has no microphone access. Allow it for the Google app in Settings → Apps → Google → Permissions.";
    case "language-not-supported":
      return ar
        ? "خدمة الصوت على هاتفك لا تدعم هذه اللغة. غيّر لغة الصوت من إعدادات زميل، أو نزّل العربية من إعدادات الكتابة الصوتية في Google."
        : "Your phone's speech service doesn't support this language. Change the voice language in Zamil's settings, or download it in Google voice typing settings.";
    case "unavailable":
      return ar ? "لا توجد خدمة للتعرف على الصوت على هاتفك. ثبّت أو حدّث تطبيق Google." : "Your phone has no speech service. Install or update the Google app.";
    case "network":
      return ar ? "تحتاج إلى اتصال بالإنترنت لتحويل الصوت إلى نص." : "Voice typing needs an internet connection.";
    case "busy":
      return ar ? "الميكروفون مشغول الآن. حاول بعد لحظة." : "The microphone is busy. Try again in a moment.";
    default:
      return ar ? `تعذّر تشغيل الإدخال الصوتي (${code}). حاول مرة أخرى.` : `Couldn't start voice input (${code}). Please try again.`;
  }
}

export async function micAllowed(): Promise<boolean> {
  const r = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  return r.granted;
}

export function speechAvailable(): boolean {
  try {
    return ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    return false;
  }
}

/**
 * Dictation with Android's own speech recognizer (free, no model download).
 * `onText` gets the whole transcript of the session as it grows.
 */
export function useDictation(onText: (text: string, final: boolean) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finalText = useRef("");
  const active = useRef(false);
  const retrying = useRef(false);

  function begin() {
    retrying.current = false;
    try {
      ExpoSpeechRecognitionModule.start({
        ...recognizerOptions(true),
        androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2500 },
      });
    } catch {
      active.current = false;
      setListening(false);
      setError(speechErrorText("unknown", useLangStore.getState().lang));
    }
  }

  useSpeechRecognitionEvent("start", () => active.current && setListening(true));
  useSpeechRecognitionEvent("end", () => {
    if (!active.current || retrying.current) return;
    active.current = false;
    setListening(false);
    onText(finalText.current.trim(), true);
  });
  useSpeechRecognitionEvent("result", (e) => {
    if (!active.current) return;
    const best = e.results[0]?.transcript ?? "";
    if (best) keepSetup();
    if (e.isFinal) {
      finalText.current = `${finalText.current} ${best}`.trim();
      onText(finalText.current, false);
    } else onText(`${finalText.current} ${best}`.trim(), false);
  });
  useSpeechRecognitionEvent("error", (e) => {
    if (!active.current || retrying.current) return;
    if (!finalText.current && nextSetup(e.error)) {
      // Give the failed service a moment to let go of the microphone.
      retrying.current = true;
      setTimeout(() => active.current && begin(), 350);
      return;
    }
    active.current = false;
    setListening(false);
    const msg = speechErrorText(e.error, useLangStore.getState().lang);
    if (msg) setError(msg);
  });

  async function start() {
    setError(null);
    const lang = useLangStore.getState().lang;
    if (!speechAvailable()) {
      setError(speechErrorText("unavailable", lang));
      return;
    }
    if (!(await micAllowed())) {
      setError(speechErrorText("not-allowed", lang));
      return;
    }
    finalText.current = "";
    active.current = true;
    setListening(true);
    resetSetups();
    begin();
  }
  function stop() {
    ExpoSpeechRecognitionModule.stop();
  }
  function cancel() {
    active.current = false;
    setListening(false);
    ExpoSpeechRecognitionModule.abort();
  }
  return { listening, error, start, stop, cancel };
}
