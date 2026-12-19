"use client";

/**
 * Free text-to-speech for replies.
 * 1) The browser's own voices (Web Speech API) when one exists for the language.
 * 2) Otherwise Piper voices running in the browser (open source, MIT) via
 *    @diffusionstudio/vits-web: the voice model downloads once (~20–60 MB)
 *    and is cached on the device. Covers Arabic, English and ~30 other languages.
 */

type Lang = "ar" | "en" | "fr" | "es" | "de" | "tr" | "ru" | "zh" | "fa" | "it" | "pt" | "uk";

/** Piper voice per language (small/fast models where available). */
const PIPER_VOICE: Record<Lang, string> = {
  ar: "ar_JO-kareem-low",
  en: "en_US-lessac-low",
  fr: "fr_FR-siwis-low",
  es: "es_ES-carlfm-x_low",
  de: "de_DE-thorsten-low",
  tr: "tr_TR-dfki-medium",
  ru: "ru_RU-denis-medium",
  zh: "zh_CN-huayan-x_low",
  fa: "fa_IR-amir-medium",
  it: "it_IT-riccardo-x_low",
  pt: "pt_BR-edresson-low",
  uk: "uk_UA-lada-x_low",
};

const BCP47: Record<Lang, string> = {
  ar: "ar", en: "en", fr: "fr", es: "es", de: "de", tr: "tr", ru: "ru", zh: "zh", fa: "fa", it: "it", pt: "pt", uk: "uk",
};

/** Rough language guess from the text itself. */
export function detectSpeechLang(text: string): Lang {
  const s = text.slice(0, 600);
  const count = (re: RegExp) => (s.match(re) ?? []).length;
  const arabicScript = count(/[\u0600-\u06FF]/g);
  if (arabicScript > 0) return /[پچژگ]/.test(s) ? "fa" : "ar";
  if (count(/[\u4E00-\u9FFF]/g) > 0) return "zh";
  if (count(/[\u0400-\u04FF]/g) > 0) return /[ієїґ]/i.test(s) ? "uk" : "ru";
  const lower = ` ${s.toLowerCase()} `;
  const score = (words: string[]) => words.reduce((n, w) => n + (lower.includes(` ${w} `) ? 1 : 0), 0);
  const scores: [Lang, number][] = [
    ["fr", score(["le", "la", "les", "est", "et", "une", "des", "pour", "avec", "vous"])],
    ["es", score(["el", "los", "las", "es", "una", "para", "con", "por", "que", "usted"])],
    ["de", score(["der", "die", "das", "und", "ist", "nicht", "mit", "ich", "sie", "ein"])],
    ["tr", score(["ve", "bir", "bu", "için", "ile", "değil", "çok", "ben", "sen"])],
    ["it", score(["il", "che", "di", "per", "una", "sono", "non", "con", "gli"])],
    ["pt", score(["o", "os", "que", "não", "uma", "para", "com", "você", "está"])],
  ];
  const best = scores.sort((a, b) => b[1] - a[1])[0];
  return best[1] >= 3 ? best[0] : "en";
}

/** Plain text for speech: no markdown, links, code or citation markers. */
export function speakableText(text: string): string {
  return text
    .replace(/<<suggest:[^>]*>>/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\[(\d+)\]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_`#>|~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split long text into sentence chunks so playback starts quickly. */
export function speechChunks(text: string, max = 280): string[] {
  const parts = text.split(/(?<=[.!?؟。!\n])\s+/);
  const out: string[] = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + " " + p).trim().length > max && cur) {
      out.push(cur.trim());
      cur = p;
    } else cur = `${cur} ${p}`;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.flatMap((c) => (c.length > max * 1.5 ? c.match(new RegExp(`.{1,${max}}(\\s|$)`, "g")) ?? [c] : [c]));
}

let stopFn: (() => void) | null = null;

export function stopSpeaking() {
  stopFn?.();
  stopFn = null;
}

async function browserVoice(lang: Lang): Promise<SpeechSynthesisVoice | null> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const pick = () => window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(BCP47[lang])) ?? null;
  const now = pick();
  if (now || window.speechSynthesis.getVoices().length > 0) return now;
  // Voices load asynchronously in some browsers.
  await new Promise<void>((r) => {
    const t = setTimeout(r, 700);
    window.speechSynthesis.addEventListener("voiceschanged", () => {
      clearTimeout(t);
      r();
    }, { once: true });
  });
  return pick();
}

export interface SpeakCallbacks {
  /** Downloading the voice model (first time only for that language). */
  onLoading?: (progress: number | null) => void;
  onStart?: () => void;
  onEnd?: () => void;
}

/** Read `raw` aloud. Resolves when playback ends or is stopped. */
export async function speak(raw: string, cb: SpeakCallbacks = {}): Promise<void> {
  stopSpeaking();
  const text = speakableText(raw);
  if (!text) return;
  const lang = detectSpeechLang(text);
  let stopped = false;
  const end = () => {
    if (stopFn) stopFn = null;
    cb.onEnd?.();
  };

  const voice = await browserVoice(lang);
  if (voice) {
    const synth = window.speechSynthesis;
    const chunks = speechChunks(text);
    stopFn = () => {
      stopped = true;
      synth.cancel();
    };
    cb.onStart?.();
    for (const chunk of chunks) {
      if (stopped) break;
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(chunk);
        u.voice = voice;
        u.lang = voice.lang;
        u.onend = () => resolve();
        u.onerror = () => resolve();
        synth.speak(u);
      });
    }
    end();
    return;
  }

  // Piper (open source) in the browser.
  cb.onLoading?.(null);
  const tts = await import("@diffusionstudio/vits-web");
  const voiceId = PIPER_VOICE[lang] as Parameters<typeof tts.predict>[0]["voiceId"];
  const audio = new Audio();
  stopFn = () => {
    stopped = true;
    audio.pause();
  };
  let started = false;
  for (const chunk of speechChunks(text)) {
    if (stopped) break;
    const wav = await tts.predict({ text: chunk, voiceId }, (p) => {
      if (!started && p.total) cb.onLoading?.(Math.round((p.loaded / p.total) * 100));
    });
    if (stopped) break;
    if (!started) {
      started = true;
      cb.onStart?.();
    }
    const url = URL.createObjectURL(wav);
    await new Promise<void>((resolve) => {
      audio.src = url;
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      audio.onpause = () => {
        if (stopped) resolve();
      };
      void audio.play().catch(() => resolve());
    });
    URL.revokeObjectURL(url);
  }
  end();
}
