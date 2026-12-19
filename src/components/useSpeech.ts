"use client";

import { useEffect, useRef, useState } from "react";
import { inPiBrowser } from "@/lib/client/pi";

/** Minimal typing for the Web Speech API (not in TypeScript's DOM lib everywhere). */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e?: { error?: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

type Ctor = new () => SpeechRecognitionLike;

function speechCtor(): Ctor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Voice input with the browser's own speech recognition (free, light, many
 * languages; Arabic works well in Chrome/Edge/Safari). `onText` gets the full
 * transcript of the session as it grows. Pi Browser has no speech
 * recognition, so voice is hidden there (people can use the keyboard's mic).
 */
export function useSpeech(lang: "ar" | "en", onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<"mic" | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const onTextRef = useRef(onText);

  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  useEffect(() => {
    // Feature detection must run in the browser after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(speechCtor() !== null && !inPiBrowser());
    return () => recRef.current?.stop();
  }, []);

  function start() {
    const C = speechCtor();
    if (!C || listening) return;
    const rec = new C();
    rec.lang = lang === "ar" ? "ar-EG" : "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    let finalText = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onTextRef.current((finalText + interim).trim());
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
    };
    rec.onerror = (e) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") setError("mic");
      setListening(false);
      recRef.current = null;
    };
    recRef.current = rec;
    setError(null);
    rec.start();
    setListening(true);
  }

  function stop() {
    recRef.current?.stop();
  }

  return { supported, listening, error, start, stop };
}
