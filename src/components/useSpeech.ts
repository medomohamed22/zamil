"use client";

import { useEffect, useRef, useState } from "react";
import { micAvailable, onModelProgress, startRecording, transcribe, type Recording } from "@/lib/client/localStt";

/** Minimal typing for the Web Speech API (not in TypeScript's DOM lib everywhere). */
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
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
 * Voice input. With the browser's speech recognition when it has one
 * (Chrome/Edge/Safari); otherwise (e.g. Pi Browser) the microphone records
 * and Whisper transcribes on the device — free, nothing sent to a server.
 * `onText` gets the transcript; `busy` is true while transcribing and
 * `progress` shows the one-time model download (0–100, else null).
 */
export function useSpeech(lang: "ar" | "en", onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<"mic" | "failed" | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const localRef = useRef<Recording | null>(null);
  const onTextRef = useRef(onText);

  useEffect(() => {
    onTextRef.current = onText;
  }, [onText]);

  useEffect(() => {
    // Feature detection must run in the browser after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(speechCtor() !== null || micAvailable());
    const off = onModelProgress(setProgress);
    return () => {
      off();
      recRef.current?.stop();
      localRef.current?.cancel();
    };
  }, []);

  async function startLocal() {
    setError(null);
    try {
      const rec = await startRecording();
      localRef.current = rec;
      setListening(true);
      // Stop by itself after a minute.
      setTimeout(() => localRef.current === rec && void stopLocal(), 60_000);
    } catch {
      setError("mic");
    }
  }

  async function stopLocal() {
    const rec = localRef.current;
    if (!rec) return;
    localRef.current = null;
    setListening(false);
    setBusy(true);
    try {
      const text = await transcribe(await rec.stop(), lang);
      if (text) onTextRef.current(text);
    } catch {
      setError("failed");
    } finally {
      setBusy(false);
    }
  }

  function start() {
    const C = speechCtor();
    if (listening || busy) return;
    if (!C) {
      void startLocal();
      return;
    }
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
    rec.onerror = () => {
      setListening(false);
      recRef.current = null;
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  }

  function stop() {
    if (localRef.current) void stopLocal();
    else recRef.current?.stop();
  }

  return { supported, listening, busy, progress, error, start, stop };
}
