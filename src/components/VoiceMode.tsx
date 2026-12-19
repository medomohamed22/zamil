"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { visibleText } from "@/lib/client/chatState";
import { speak, stopSpeaking } from "@/lib/client/tts";
import { t, type UILang } from "@/lib/i18n";
import { Icon } from "./icons";
import { micAvailable, onModelProgress, startRecording, transcribe, type Recording } from "@/lib/client/localStt";

type Phase = "listening" | "thinking" | "speaking" | "idle";

interface Rec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function recCtor(): (new () => Rec) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Plain text for speech: no markdown, links, code or citation markers. */
export function speakable(text: string): string {
  return visibleText(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\[(\d+)\]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`#>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Hands-free conversation: listen → send → read the answer aloud → listen
 * again. Listening uses the browser's speech recognition; speaking uses the
 * free reader in lib/client/tts (device voices, else open-source Piper voices).
 */
export function VoiceMode({
  lang,
  sending,
  lastReply,
  onSend,
  onClose,
}: {
  lang: UILang;
  sending: boolean;
  /** Latest finished agent reply ({id, text}). */
  lastReply: { id: string; text: string } | null;
  onSend: (text: string) => void;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [heard, setHeard] = useState("");
  const recRef = useRef<Rec | null>(null);
  const waitingFor = useRef<string | null>(null);
  const alive = useRef(true);

  const localRef = useRef<Recording | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  /** No Web Speech API (e.g. Pi Browser): record, stop on silence, transcribe on the device. */
  async function listenLocal() {
    let rec: Recording;
    try {
      rec = await startRecording();
    } catch {
      if (alive.current) {
        setPhase("idle");
        setHeard(t(lang, "micBlocked"));
      }
      return;
    }
    if (!alive.current) return rec.cancel();
    localRef.current = rec;
    setHeard("");
    setPhase("listening");
    const started = Date.now();
    let spoke = false;
    let quietSince = 0;
    await new Promise<void>((resolve) => {
      const tick = setInterval(() => {
        if (!alive.current || localRef.current !== rec) return (clearInterval(tick), resolve());
        const lv = rec.level();
        const now = Date.now();
        if (lv > 0.08) {
          spoke = true;
          quietSince = 0;
        } else if (spoke) {
          quietSince ||= now;
        }
        const done = (spoke && quietSince && now - quietSince > 1300) || now - started > 30_000 || (!spoke && now - started > 8_000);
        if (done) {
          clearInterval(tick);
          resolve();
        }
      }, 100);
    });
    if (localRef.current !== rec) return; // stopped by the user (handled there)
    await finishLocal(rec, spoke);
  }

  async function finishLocal(rec: Recording, spoke = true) {
    localRef.current = null;
    if (!spoke) {
      rec.cancel();
      if (alive.current) setPhase("idle");
      return;
    }
    setPhase("thinking");
    setHeard(t(lang, "transcribing"));
    try {
      const text = await transcribe(await rec.stop(), lang);
      if (!alive.current) return;
      if (text) {
        setHeard(text);
        waitingFor.current = lastReply?.id ?? "none";
        onSend(text);
      } else {
        setHeard("");
        setPhase("idle");
      }
    } catch {
      if (alive.current) {
        setHeard(t(lang, "transcribeFailed"));
        setPhase("idle");
      }
    }
  }

  function listen() {
    const C = recCtor();
    if (!alive.current) return;
    if (!C) {
      if (micAvailable()) void listenLocal();
      else setHeard(t(lang, "micUnavailable"));
      return;
    }
    const rec = new C();
    rec.lang = lang === "ar" ? "ar-EG" : "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    let text = "";
    rec.onresult = (e) => {
      let all = "";
      for (let i = 0; i < e.results.length; i++) all += e.results[i][0].transcript;
      text = all.trim();
      setHeard(text);
    };
    rec.onend = () => {
      recRef.current = null;
      if (!alive.current) return;
      if (text) {
        waitingFor.current = lastReply?.id ?? "none";
        setPhase("thinking");
        onSend(text);
      } else setPhase("idle");
    };
    rec.onerror = () => {
      recRef.current = null;
      if (alive.current) setPhase("idle");
    };
    recRef.current = rec;
    setHeard("");
    setPhase("listening");
    rec.start();
  }

  // A new reply finished → read it aloud, then listen again.
  useEffect(() => {
    if (phase !== "thinking" || sending || !lastReply || lastReply.id === waitingFor.current) return;
    waitingFor.current = null;
    // Same free reader as the speaker button: device voices, else Piper in the browser.
    void speak(lastReply.text, { onEnd: () => alive.current && listen() }).catch(() => alive.current && setPhase("idle"));
    setPhase("speaking");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, sending, lastReply]);

  useEffect(() => {
    alive.current = true;
    // Start listening as soon as the voice screen opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    listen();
    const off = onModelProgress((p) => setProgress(p));
    return () => {
      alive.current = false;
      off();
      localRef.current?.cancel();
      localRef.current = null;
      recRef.current?.abort?.();
      recRef.current?.stop();
      stopSpeaking();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label =
    phase === "listening" ? t(lang, "voiceListening") : phase === "thinking" ? t(lang, "voiceThinking") : phase === "speaking" ? t(lang, "voiceSpeaking") : t(lang, "voiceTapToTalk");

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t(lang, "voiceMode")} className="animate-zamil-fade fixed inset-0 z-[100] flex flex-col items-center justify-between bg-black px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(1.5rem,env(safe-area-inset-top))] text-white">
      <p className="text-sm font-semibold text-white/60">{t(lang, "voiceMode")}</p>
      <div className="flex flex-col items-center gap-8">
        <button
          type="button"
          onClick={() => {
            if (phase === "speaking") {
              stopSpeaking();
              listen();
            } else if (phase === "idle") listen();
            else if (phase === "listening") {
              if (localRef.current) void finishLocal(localRef.current);
              else recRef.current?.stop();
            }
          }}
          aria-label={label}
          className={`flex h-40 w-40 items-center justify-center rounded-full transition ${
            phase === "listening"
              ? "animate-pulse bg-white text-black"
              : phase === "speaking"
                ? "bg-white/90 text-black ring-8 ring-white/20"
                : phase === "thinking"
                  ? "bg-white/20"
                  : "bg-white/10"
          }`}
        >
          <Icon name={phase === "speaking" ? "volume" : phase === "thinking" ? "sparkle" : "mic"} className="h-14 w-14" />
        </button>
        <p className="text-lg font-semibold">{label}</p>
        <p dir="auto" className="min-h-12 max-w-md text-center text-base text-white/70">{heard}</p>
        {progress !== null && (
          <p className="text-xs text-white/60">{t(lang, "voiceModelDownload").replace("{n}", String(progress))}</p>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={t(lang, "close")}
        className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10 transition hover:bg-white/20"
      >
        <Icon name="close" className="h-6 w-6" />
      </button>
    </div>,
    document.body,
  );
}
