"use client";

/**
 * Speech to text without the Web Speech API: record with the microphone,
 * then transcribe on the device with Whisper (see whisper.worker.ts).
 * Free — nothing is sent to a server.
 */

export function micAvailable(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
}

export interface Recording {
  /** Stop and get 16 kHz mono samples. */
  stop: () => Promise<Float32Array>;
  /** Stop without keeping anything. */
  cancel: () => void;
  /** 0..1 loudness, for a live level meter and silence detection. */
  level: () => number;
}

export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const rec = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.start(250);
  // Live level meter.
  const ctx = new AudioContext();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const level = () => {
    analyser.getByteTimeDomainData(buf);
    let sum = 0;
    for (const v of buf) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / buf.length) * 4);
  };
  const end = () => {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };
  return {
    level,
    cancel: () => {
      if (rec.state !== "inactive") rec.stop();
      end();
    },
    stop: () =>
      new Promise((resolve, reject) => {
        rec.onstop = async () => {
          end();
          try {
            const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
            resolve(await to16kMono(blob));
          } catch (err) {
            reject(err);
          }
        };
        rec.stop();
      }),
  };
}

async function to16kMono(blob: Blob): Promise<Float32Array> {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  void ctx.close();
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * 16000)), 16000);
  const node = off.createBufferSource();
  node.buffer = decoded;
  node.connect(off.destination);
  node.start();
  const rendered = await off.startRendering();
  return rendered.getChannelData(0);
}

let worker: Worker | null = null;
let seq = 0;
const listeners = new Set<(p: number | null) => void>();

/** Download progress of the speech model (0–100), null when ready. */
export function onModelProgress(fn: (p: number | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (e: MessageEvent<{ type: string; progress?: number }>) => {
      if (e.data.type === "progress") listeners.forEach((l) => l(Math.round(e.data.progress ?? 0)));
      if (e.data.type === "ready") listeners.forEach((l) => l(null));
    });
  }
  return worker;
}

export function transcribe(audio: Float32Array, lang: "ar" | "en"): Promise<string> {
  const w = getWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const on = (e: MessageEvent<{ type: string; id?: number; text?: string; message?: string }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener("message", on);
      if (e.data.type === "result") resolve(e.data.text ?? "");
      else reject(new Error(e.data.message ?? "transcription failed"));
    };
    w.addEventListener("message", on);
    w.postMessage({ id, audio, lang }, [audio.buffer]);
  });
}
