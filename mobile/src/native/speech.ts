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
 * Options for Android's recognizer: continuous mode needs Android 13+, and a
 * known recognition service is preferred (Google's when the phone has it).
 */
export function recognizerOptions(continuous: boolean) {
  let service: string | undefined;
  try {
    const list = ExpoSpeechRecognitionModule.getSpeechRecognitionServices();
    service = ["com.google.android.googlequicksearchbox", "com.google.android.as"].find((p) => list.includes(p)) ?? undefined;
  } catch {
    service = undefined;
  }
  const v = typeof Platform.Version === "number" ? Platform.Version : Number(Platform.Version);
  return {
    lang: voiceLang(),
    interimResults: true,
    continuous: continuous && v >= 33,
    addsPunctuation: true,
    ...(service ? { androidRecognitionServicePackage: service } : {}),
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
    case "language-not-supported":
      return ar
        ? "خدمة التعرف على الصوت غير متاحة. ثبّت أو حدّث تطبيق Google ثم حاول مرة أخرى."
        : "Speech recognition isn't available. Install or update the Google app, then try again.";
    case "network":
      return ar ? "تحتاج إلى اتصال بالإنترنت لتحويل الصوت إلى نص." : "Voice typing needs an internet connection.";
    case "busy":
      return ar ? "الميكروفون مشغول الآن. حاول بعد لحظة." : "The microphone is busy. Try again in a moment.";
    default:
      return ar ? "تعذّر تشغيل الإدخال الصوتي. حاول مرة أخرى." : "Couldn't start voice input. Please try again.";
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

  useSpeechRecognitionEvent("start", () => active.current && setListening(true));
  useSpeechRecognitionEvent("end", () => {
    if (!active.current) return;
    active.current = false;
    setListening(false);
    onText(finalText.current.trim(), true);
  });
  useSpeechRecognitionEvent("result", (e) => {
    if (!active.current) return;
    const best = e.results[0]?.transcript ?? "";
    if (e.isFinal) {
      finalText.current = `${finalText.current} ${best}`.trim();
      onText(finalText.current, false);
    } else onText(`${finalText.current} ${best}`.trim(), false);
  });
  useSpeechRecognitionEvent("error", (e) => {
    if (!active.current) return;
    active.current = false;
    setListening(false);
    const msg = speechErrorText(e.error, useLangStore.getState().lang);
    if (msg) setError(msg);
  });

  async function start() {
    setError(null);
    const lang = useLangStore.getState().lang;
    if (!speechAvailable()) {
      setError(speechErrorText("service-not-allowed", lang));
      return;
    }
    if (!(await micAllowed())) {
      setError(speechErrorText("not-allowed", lang));
      return;
    }
    finalText.current = "";
    active.current = true;
    setListening(true);
    try {
      ExpoSpeechRecognitionModule.start({
        ...recognizerOptions(true),
        androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2500 },
      });
    } catch {
      active.current = false;
      setListening(false);
      setError(speechErrorText("unknown", lang));
    }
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
