/*
 * Zamil Studio: reads the user's video and sound files and writes MP4, GIF, MP3 and pictures.
 * Only our own code runs here; what the model wrote draws in the worker.
 */
/* global Mediabunny, MediabunnyAacEncoder, MediabunnyMp3Encoder */
(() => {
const SR = 44100;
const MAX_EDGE = 1920;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const even = (n) => 2 * Math.round(n / 2);
const scripts = new Map();
const load = (f) => {
  if (!scripts.has(f))
    scripts.set(
      f,
      new Promise((ok, fail) => {
        const s = document.createElement("script");
        s.src = f;
        s.onload = ok;
        s.onerror = () => { scripts.delete(f); fail(new Error(`${f} didn't load. Check the connection.`)); };
        document.head.append(s);
      }),
    );
  return scripts.get(f);
};

/* ------------------------------ Clips ------------------------------ */

/** A video or sound file of the user, read from the device piece by piece. */
async function openClip(blob, name) {
  await load("mediabunny.js");
  const input = new Mediabunny.Input({ source: new Mediabunny.BlobSource(blob), formats: Mediabunny.ALL_FORMATS });
  let video, audio, duration;
  try {
    [video, audio, duration] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack(), await input.computeDuration()];
  } catch {
    throw new Error(`"${name}" can't be opened on this device.`);
  }
  const canVideo = video && (await video.canDecode());
  const canAudio = audio && (await audio.canDecode());
  if (video && !canVideo) throw new Error(`This device can't play the video format of "${name}".`);
  let width = 0, height = 0, sink = null;
  if (canVideo) {
    [width, height] = [video.displayWidth, video.displayHeight];
    const s = Math.min(1, MAX_EDGE / Math.max(width, height));
    sink = new Mediabunny.CanvasSink(video, { ...(s < 1 ? { width: even(width * s), height: even(height * s), fit: "fill" } : {}), poolSize: 4 });
  }
  let it = null, cur = null, next = null;
  return {
    name, duration, width, height, hasAudio: Boolean(canAudio),
    async frame(t) {
      if (!sink) return null;
      t = clamp(t, 0, Math.max(0, duration - 0.001));
      if (!it || t < (cur?.timestamp ?? 0) - 0.001 || t > (next?.timestamp ?? cur?.timestamp ?? 0) + 1.2) {
        await it?.return();
        it = sink.canvases(t);
        cur = (await it.next()).value ?? cur;
        next = (await it.next()).value ?? null;
      }
      while (next && next.timestamp <= t + 0.001) {
        cur = next;
        next = (await it.next()).value ?? null;
      }
      return cur?.canvas ?? null;
    },
    /** Mix from…to into L/R at `at` seconds. */
    async mix(L, R, { from, to, at, speed = 1, volume = 1 }, progress) {
      if (!canAudio || volume <= 0) return;
      const s = new Mediabunny.AudioSampleSink(audio);
      progress?.(0);
      const end = Math.min(L.length, Math.ceil((at + (to - from) / speed) * SR));
      for await (const a of s.samples(from, to)) {
        const n = a.numberOfFrames, ch = [];
        for (let c = 0; c < Math.min(2, a.numberOfChannels); c++) {
          ch[c] = new Float32Array(n);
          a.copyTo(ch[c], { planeIndex: c, format: "f32-planar" });
        }
        const l = ch[0], r = ch[1] ?? ch[0], rate = a.sampleRate * speed;
        const start = at + (a.timestamp - from) / speed;
        const i1 = Math.min(end, Math.ceil((start + n / rate) * SR));
        for (let i = Math.max(0, Math.round(at * SR), Math.ceil(start * SR)); i < i1; i++) {
          const x = (i / SR - start) * rate, j = Math.floor(x), f = x - j;
          if (j < 0 || j >= n) continue;
          const j2 = Math.min(n - 1, j + 1);
          L[i] += (l[j] + (l[j2] - l[j]) * f) * volume;
          R[i] += (r[j] + (r[j2] - r[j]) * f) * volume;
        }
        a.close();
      }
    },
  };
}

/** Problems a person would notice: words outside the picture, words over words, empty frames. */
function problems(reports, w, h) {
  const out = new Set();
  for (const { t, items } of reports) {
    items.forEach((a, i) => {
      const off = Math.max(-a.x1, -a.y1, a.x2 - w, a.y2 - h);
      if (off > w * 0.005) out.add(`"${a.text}" goes ${Math.round(off)}px outside the picture at ${t.toFixed(1)} s`);
      if (a.size < Math.min(w, h) * 0.022) out.add(`"${a.text}" is too small to read (${Math.round(a.size)}px)`);
      for (const b of items.slice(i + 1)) {
        const ix = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1), iy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
        const small = Math.min((a.x2 - a.x1) * (a.y2 - a.y1), (b.x2 - b.x1) * (b.y2 - b.y1));
        if (ix > 0 && iy > 0 && ix * iy > small * 0.2) out.add(`"${a.text}" and "${b.text}" overlap at ${t.toFixed(1)} s`);
      }
    });
  }
  return [...out].slice(0, 8);
}

async function audioTrack(output, pcm, mp4) {
  const M = Mediabunny;
  let codec = await M.getFirstEncodableAudioCodec(mp4 ? ["aac"] : ["opus"], { numberOfChannels: 2, sampleRate: SR }).catch(() => null);
  if (!codec && mp4) {
    try {
      await load("aac.js");
      MediabunnyAacEncoder.registerAacEncoder();
      codec = await M.getFirstEncodableAudioCodec(["aac"], { numberOfChannels: 2, sampleRate: SR });
    } catch {
      codec = null;
    }
    codec ??= await M.getFirstEncodableAudioCodec(["opus", "mp3"], { numberOfChannels: 2, sampleRate: SR }).catch(() => null);
  }
  if (!codec) return null;
  const src = new M.AudioSampleSource({ codec, bitrate: 160_000 });
  output.addAudioTrack(src);
  return src;
}
async function feed(src, [L, R], from, to) {
  for (let i = Math.floor(from * SR); i < Math.min(L.length, Math.floor(to * SR)); i += SR / 2) {
    const n = Math.min(SR / 2, L.length - i, Math.floor(to * SR) - i);
    const data = new Float32Array(n * 2);
    data.set(L.subarray(i, i + n), 0);
    data.set(R.subarray(i, i + n), n);
    const s = new Mediabunny.AudioSample({ data, format: "f32-planar", numberOfChannels: 2, sampleRate: SR, timestamp: i / SR });
    await src.add(s);
    s.close();
  }
}


/** One opened scene or recipe: `ask(op, args, transfer)` talks to the worker that draws it. */
window.openStudio = async (job, ask) => {
  const clips = {}, facts = {};
  for (const [name, blob] of Object.entries(job.files ?? {})) {
    if (!blob) continue;
    const c = (clips[name] = await openClip(blob, name));
    facts[name] = { duration: c.duration, width: c.width, height: c.height, hasAudio: c.hasAudio };
  }
  const p = await ask("open", { code: job.code, recipe: job.recipe, images: job.images, clips: facts });
  if (!p.ok) throw new Error(p.error);
  const say = (r) => { if (!r.ok) throw new Error(r.error); return r; };

  /** The clips' pictures for moment t. */
  async function framesAt(t) {
    const out = {}, move = [];
    for (const m of p.plan) {
      if (t < m.at || (t >= m.end && !(m === p.plan[p.plan.length - 1] && job.recipe))) continue;
      const u = Math.min(t, m.end - 0.001) - m.at, len = m.to - m.from;
      const c = await clips[m.file].frame(m.from + (m.loop ? u % len : u * m.speed));
      if (c) { out[m.key] = await createImageBitmap(c); move.push(out[m.key]); }
    }
    return [out, move];
  }
  async function paint(t, o = {}) {
    const [frames, move] = await framesAt(t);
    return say(await ask("paint", { t, frames, ...o }, move));
  }
  let mixed = null;
  async function pcm(progress) {
    if (!p.sound) return null;
    if (mixed) return mixed;
    const [L, R] = say(await ask("music")).pcm;
    for (const m of p.plan) await clips[m.file].mix(L, R, m, progress);
    const n = L.length, f = (p.mixing.fade ?? 0) * SR;
    let peak = 0;
    if (p.mixing.normalize) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    const g = peak > 0.001 ? Math.min(12, 0.95 / peak) : 1;
    for (let i = 0; i < n; i++) {
      const q = g * (f ? Math.min(1, i / f, (n - i) / f) : 1);
      L[i] = clamp(L[i] * q, -1, 1);
      R[i] = clamp(R[i] * q, -1, 1);
    }
    return (mixed = [L, R]);
  }

  /** A sheet of frames for the model to look at, and what is wrong with them. */
  async function check() {
    const info = { width: p.width, height: p.height, duration: p.duration, fps: p.fps, sound: p.sound };
    if (p.audioOnly) return { ...info, problems: [] };
    const still = p.duration === 0, tall = p.height > p.width;
    const n = still ? 1 : p.duration < 4 ? 4 : 6, cols = still ? 1 : tall ? 3 : 2;
    const cw = still ? Math.min(768, p.width) : tall ? 300 : 400, ch = Math.round((cw * p.height) / p.width);
    const sheet = document.createElement("canvas");
    sheet.width = cols * cw + (cols - 1) * 6;
    sheet.height = Math.ceil(n / cols) * (ch + (still ? 0 : 22));
    const x = sheet.getContext("2d");
    x.fillStyle = "#808080";
    x.fillRect(0, 0, sheet.width, sheet.height);
    const reports = [], blank = [];
    for (let i = 0; i < n; i++) {
      const t = still ? 0 : i === n - 1 ? Math.max(0, p.duration - 0.05) : ((i + 0.55) / n) * p.duration;
      const r = await paint(t, { width: cw, height: ch, report: true });
      reports.push({ t, items: r.items });
      if (r.flat) {
        // Between two shots the picture may be empty for a moment: only a lasting gap counts.
        const again = await paint(clamp(t + (t > p.duration - 1 ? -0.7 : 0.7), 0, p.duration), { width: cw, height: ch, report: true });
        again.bitmap.close();
        if (again.flat) blank.push(`${t.toFixed(1)} s`);
      }
      const cx = (i % cols) * (cw + 6), cy = Math.floor(i / cols) * (ch + 22);
      x.drawImage(r.bitmap, cx, cy);
      r.bitmap.close();
      if (!still) { x.fillStyle = "#fff"; x.font = "15px sans-serif"; x.fillText(`${t.toFixed(1)} s`, cx + 6, cy + ch + 16); }
    }
    // More moments for the text check only: overlaps often sit between the frames shown.
    if (!still && !job.recipe && p.duration < 90)
      for (let t = 0.7; t < p.duration; t += Math.max(0.8, p.duration / 24)) {
        const r = await paint(t, { width: cw, height: ch, report: true });
        r.bitmap.close();
        reports.push({ t, items: r.items });
      }
    const list = problems(reports, p.width, p.height);
    if (blank.length) list.push(`the picture is empty (one flat colour) at ${blank.join(", ")}`);
    return { ...info, problems: list, blob: await new Promise((ok) => sheet.toBlob(ok, "image/jpeg", 0.8)) };
  }

  async function video({ scale = 1 }, progress) {
    await load("mediabunny.js");
    const M = Mediabunny, width = even(p.width * scale), height = even(p.height * scale);
    const bitrate = Math.round(clamp(width * height * p.fps * 0.1, 600_000, 14_000_000));
    const codec = typeof VideoEncoder === "undefined" ? null : await M.getFirstEncodableVideoCodec(["avc", "vp9", "vp8", "av1"], { width, height, bitrate });
    if (!codec) throw new Error("no_encoder");
    // Phones and WhatsApp open H.264 in MP4; the other codecs go in WebM.
    const mp4 = codec === "avc";
    const output = new M.Output({ format: mp4 ? new M.Mp4OutputFormat({ fastStart: "in-memory" }) : new M.WebMOutputFormat(), target: new M.BufferTarget() });
    const src = new M.VideoSampleSource({ codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(src, { frameRate: p.fps });
    const sound = await pcm(progress);
    const audio = sound ? await audioTrack(output, sound, mp4) : null;
    await output.start();
    const frames = Math.max(1, Math.round(p.duration * p.fps));
    let fed = 0;
    for (let i = 0; i < frames; i++) {
      const t = i / p.fps;
      const { bitmap } = await paint(t, { width, height });
      const s = new M.VideoSample(bitmap, { timestamp: t, duration: 1 / p.fps });
      await src.add(s);
      s.close();
      bitmap.close();
      if (audio && t >= fed) { await feed(audio, sound, fed, fed + 2); fed += 2; }
      if (i % 5 === 0) progress(i / frames);
    }
    if (audio) await feed(audio, sound, fed, p.duration);
    await output.finalize();
    return { blob: new Blob([output.target.buffer], { type: mp4 ? "video/mp4" : "video/webm" }), ext: mp4 ? "mp4" : "webm", silent: Boolean(sound && !audio) };
  }

  async function sound({ format }, progress) {
    await load("mediabunny.js");
    const M = Mediabunny, data = await pcm(progress);
    if (!data) throw new Error("There is no sound in it.");
    let codec = "pcm-s16", out = new M.WavOutputFormat(), ext = "wav", type = "audio/wav";
    if (format !== "wav") {
      try {
        await load("mp3.js");
        MediabunnyMp3Encoder.registerMp3Encoder();
        if (await M.canEncodeAudio("mp3", { numberOfChannels: 2, sampleRate: SR })) [codec, out, ext, type] = ["mp3", new M.Mp3OutputFormat(), "mp3", "audio/mpeg"];
      } catch {
        // WAV works everywhere.
      }
    }
    const output = new M.Output({ format: out, target: new M.BufferTarget() });
    const src = new M.AudioSampleSource(codec === "mp3" ? { codec, bitrate: 160_000 } : { codec });
    output.addAudioTrack(src);
    await output.start();
    for (let t = 0; t < p.duration; t += 5) { await feed(src, data, t, Math.min(p.duration, t + 5)); progress(t / p.duration); }
    await output.finalize();
    return { blob: new Blob([output.target.buffer], { type }), ext };
  }

  async function gif(_, progress) {
    window.module = { exports: {} };
    window.exports = window.module.exports;
    await load("gifenc.js");
    window.gifenc ??= window.module.exports;
    const { GIFEncoder, quantize, applyPalette } = window.gifenc;
    const s = Math.min(1, 480 / Math.max(p.width, p.height)), w = even(p.width * s), h = even(p.height * s);
    const fps = 12, frames = Math.max(1, Math.round(Math.min(p.duration, 20) * fps));
    const c = document.createElement("canvas");
    [c.width, c.height] = [w, h];
    const x = c.getContext("2d", { willReadFrequently: true }), out = GIFEncoder();
    for (let i = 0; i < frames; i++) {
      const { bitmap } = await paint(i / fps, { width: w, height: h });
      x.drawImage(bitmap, 0, 0);
      bitmap.close();
      const { data } = x.getImageData(0, 0, w, h);
      const palette = quantize(data, 256, { format: "rgb565" });
      out.writeFrame(applyPalette(data, palette, "rgb565"), w, h, { palette, delay: 1000 / fps });
      progress(i / frames);
    }
    out.finish();
    return { blob: new Blob([out.bytes()], { type: "image/gif" }), ext: "gif" };
  }

  async function picture({ t = 0, scale = 1, type = "image/png" }) {
    const { bitmap } = await paint(t, { width: even(p.width * scale), height: even(p.height * scale) });
    const c = document.createElement("canvas");
    [c.width, c.height] = [bitmap.width, bitmap.height];
    c.getContext("2d").drawImage(bitmap, 0, 0);
    bitmap.close();
    return { blob: await new Promise((ok) => c.toBlob(ok, type, 0.92)), ext: type === "image/png" ? "png" : "jpg" };
  }
  return { info: p, paint, pcm, check, video, sound, gif, picture };
};

let matting = null;
/** Cut people out of a photo (MODNet, Apache-2.0): the picture with a transparent background. */
window.cutOut = async ({ blob }) => {
  await load("ort.js");
  const ort = window.ort;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("./", location.href).href;
  matting ??= await ort.InferenceSession.create(new URL("modnet.onnx", location.href).href, { executionProviders: ["wasm"] });
  const img = await createImageBitmap(blob);
  // The model wants a short side near 512, in steps of 32.
  const s = 512 / Math.min(img.width, img.height), w = Math.min(1024, Math.round((img.width * s) / 32) * 32), h = Math.min(1024, Math.round((img.height * s) / 32) * 32);
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  let x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, w, h);
  const px = x.getImageData(0, 0, w, h), input = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) input[k * w * h + i] = px.data[i * 4 + k] / 127.5 - 1;
  const out = await matting.run({ [matting.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, h, w]) });
  const a = out[matting.outputNames[0]].data;
  let covered = 0;
  for (let i = 0; i < w * h; i++) { px.data[i * 4 + 3] = Math.round(clamp(a[i], 0, 1) * 255); covered += a[i]; }
  if (covered / (w * h) < 0.01) throw new Error("no person found in the picture");
  x.putImageData(px, 0, 0);
  const full = document.createElement("canvas");
  [full.width, full.height] = [img.width, img.height];
  x = full.getContext("2d");
  x.imageSmoothingQuality = "high";
  x.drawImage(c, 0, 0, img.width, img.height);
  // Sharp colours from the photo, only where the mask is.
  x.globalCompositeOperation = "source-in";
  x.drawImage(img, 0, 0);
  return { blob: await new Promise((ok) => full.toBlob(ok, "image/webp", 0.92)) };
};

/* ------------------------------ Touch a thing in a photo ------------------------------ */

let seeing = null, naming = null, seen = null;
/** Read a photo once, so that every touch after it is answered at once. SlimSAM, Apache 2.0. */
window.touchOpen = async ({ blob }) => {
  await load("ort.js");
  const ort = window.ort;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL("./", location.href).href;
  const get = (f) => ort.InferenceSession.create(new URL(f, location.href).href, { executionProviders: ["wasm"] });
  [seeing, naming] = [seeing ?? (await get("touch-see.onnx")), naming ?? (await get("touch-pick.onnx"))];
  const img = await createImageBitmap(blob);
  const k = 1024 / Math.max(img.width, img.height), w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingQuality = "high";
  x.drawImage(img, 0, 0, w, h);
  const px = x.getImageData(0, 0, w, h).data, input = new Float32Array(3 * 1024 * 1024), mean = [123.675, 116.28, 103.53], sd = [58.395, 57.12, 57.375];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let q = 0; q < 3; q++) input[q * 1048576 + j * 1024 + i] = (px[(j * w + i) * 4 + q] - mean[q]) / sd[q];
  const out = await seeing.run({ pixel_values: new ort.Tensor("float32", input, [1, 3, 1024, 1024]) });
  seen = { a: out.image_embeddings, b: out.image_positional_embeddings, w, h };
  return { width: img.width, height: img.height };
};

/** Only what hangs together with the touched places, without pinholes. Returns how many points it has. */
function onePiece(data, w, h, points) {
  const seen = new Int32Array(w * h), sizes = [0], stack = [];
  const flood = (start, n, want) => {
    let size = 0, rim = false;
    stack.push(start);
    seen[start] = n;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      size++;
      if (!x || !y || x === w - 1 || y === h - 1) rim = true;
      for (const q of [x && p - 1, x < w - 1 && p + 1, y && p - w, y < h - 1 && p + w]) if (q !== false && q >= 0 && !seen[q] && (data[q] > 127) === want) { seen[q] = n; stack.push(q); }
    }
    return [size, rim];
  };
  const touched = new Set();
  for (let p = 0; p < data.length; p++) if (data[p] > 127 && !seen[p]) sizes.push(flood(p, sizes.length, true)[0]);
  for (const [x, y, yes] of points) if (yes) {
    // The place itself, or the nearest part close to it.
    let best = 0, far = 36;
    const [a, b] = [Math.min(w - 1, x * w) | 0, Math.min(h - 1, y * h) | 0];
    for (let j = Math.max(0, b - 6); j < Math.min(h, b + 7); j++) for (let i = Math.max(0, a - 6); i < Math.min(w, a + 7); i++) {
      const n = seen[j * w + i], d = (i - a) ** 2 + (j - b) ** 2;
      if (n && d < far) [best, far] = [n, d];
    }
    if (best) touched.add(best);
  }
  if (!touched.size) touched.add(sizes.indexOf(Math.max(...sizes.slice(1), 0)));
  const main = Math.max(...[...touched].map((n) => sizes[n] ?? 0));
  let on = 0;
  for (let p = 0; p < data.length; p++) {
    const n = seen[p];
    if (n && !touched.has(n) && sizes[n] < main * 0.35) data[p] = 0;
  }
  seen.fill(0);
  let n = 1;
  for (let p = 0; p < data.length; p++) if (data[p] <= 127 && !seen[p]) {
    const [size, rim] = flood(p, n, false);
    if (!rim && size < main * 0.03) for (let q = 0; q < data.length; q++) if (seen[q] === n) data[q] = 255;
    n++;
  }
  for (const v of data) if (v > 127) on++;
  return on;
}

/** What was touched: three answers from the part to the whole, each a soft mask of the photo (256 across). Points are 0 to 1. */
window.touchAt = async ({ points }) => {
  if (!seen) throw new Error("no photo is open");
  const ort = window.ort, n = points.length;
  const out = await naming.run({
    image_embeddings: seen.a, image_positional_embeddings: seen.b,
    input_points: new ort.Tensor("float32", Float32Array.from(points.flatMap(([x, y]) => [x * seen.w, y * seen.h])), [1, 1, n, 2]),
    input_labels: new ort.Tensor("int64", BigInt64Array.from(points.map((p) => BigInt(p[2]))), [1, 1, n]),
  });
  const iou = [...out.iou_scores.data], m = out.pred_masks.data, w = Math.round(seen.w / 4), h = Math.round(seen.h / 4);
  const made = [0, 1, 2].map((k) => {
    const data = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = Math.round(255 / (1 + Math.exp(-m[k * 65536 + j * 256 + i] * 1.5)));
    const on = onePiece(data, w, h, points);
    return { name: `${iou[k].toFixed(3)} ${on / (w * h)}`, data };
  });
  return { width: w, height: h, made };
};

/** What a video or sound file is, with a few frames to look at. */
window.lookAt = async ({ blob, name }, ask) => {
  const c = await openClip(blob, name);
  const out = { duration: c.duration, width: c.width, height: c.height, sound: c.hasAudio };
  if (!c.width) return out;
  const s = await window.openStudio({ recipe: { parts: [{ file: name }], max_edge: 960 }, files: { [name]: blob } }, ask);
  return { ...out, blob: (await s.check()).blob };
};
})();
