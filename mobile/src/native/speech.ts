import { useRef, useState } from "react";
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
    if (e.error !== "no-speech" && e.error !== "aborted") setError(e.error);
  });

  async function start() {
    setError(null);
    if (!(await micAllowed())) {
      setError("not-allowed");
      return;
    }
    finalText.current = "";
    active.current = true;
    ExpoSpeechRecognitionModule.start({
      lang: voiceLang(),
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2500 },
    });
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
