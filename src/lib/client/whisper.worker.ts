/// <reference lib="webworker" />
/**
 * On-device speech to text (Whisper via transformers.js), for browsers
 * without the Web Speech API — e.g. Pi Browser. Free: the model (~80 MB) is
 * downloaded once from Hugging Face and cached by the browser; audio never
 * leaves the phone.
 */
import { pipeline, type AutomaticSpeechRecognitionPipeline } from "@huggingface/transformers";

const MODEL = "onnx-community/whisper-base";

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  asr ??= pipeline("automatic-speech-recognition", MODEL, {
    dtype: "q8",
    device: "wasm",
    progress_callback: (p: { status?: string; progress?: number; file?: string }) => {
      if (p.status === "progress" && typeof p.progress === "number") {
        self.postMessage({ type: "progress", file: p.file, progress: p.progress });
      }
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>;
  return asr;
}

self.onmessage = async (e: MessageEvent<{ id: number; audio: Float32Array; lang: "ar" | "en" }>) => {
  const { id, audio, lang } = e.data;
  try {
    const run = await load();
    self.postMessage({ type: "ready" });
    const out = (await run(audio, {
      language: lang === "ar" ? "arabic" : "english",
      task: "transcribe",
      chunk_length_s: 30,
      stride_length_s: 5,
    })) as { text?: string } | { text?: string }[];
    const text = Array.isArray(out) ? out.map((o) => o.text ?? "").join(" ") : (out.text ?? "");
    self.postMessage({ type: "result", id, text: text.trim() });
  } catch (err) {
    asr = null;
    self.postMessage({ type: "error", id, message: err instanceof Error ? err.message : String(err) });
  }
};
