/*
 * Zamil Studio's worker: draws a scene (code the model wrote) or a media recipe (cut, join,
 * caption…). It has no origin and no network beyond Zamil's own files, and its frame ends it
 * if it hangs. Reading and writing video and sound is done by the frame (media.js).
 */
/* global self, importScripts, OffscreenCanvas, FontFace, makeKit, makeMusic, addSounds */
const MAX_EDGE = 1920;
let base = "";
let program = null;
let preview = null;
let spare = null;
const loaded = new Set();
const load = (f) => {
  if (loaded.has(f)) return;
  importScripts(base + f);
  loaded.add(f);
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const even = (n) => 2 * Math.round(n / 2);

const FONTS = [["Cairo", "400", "Cairo-Regular.ttf"], ["Cairo", "700", "Cairo-Bold.ttf"], ["Cairo", "800", "Cairo-ExtraBold.ttf"], ["Tajawal", "400", "Tajawal-Regular.ttf"], ["Tajawal", "700", "Tajawal-Bold.ttf"], ["Amiri", "400", "Amiri-Regular.ttf"], ["Inter", "400 900", "Inter.woff2"], ["Playfair", "400 900", "Playfair.woff2"]];
let fonts = null;
const loadFonts = () =>
  (fonts ??= Promise.all(
    FONTS.map(async ([family, weight, file]) => {
      try {
        const face = new FontFace(family, await (await fetch(`${base}fonts/${file}`)).arrayBuffer(), { weight });
        await face.load();
        self.fonts.add(face);
      } catch {
        // The device's own font is used instead.
      }
    }),
  ));

/* ----------------------------- Programs ----------------------------- */

const SIZES = { "9:16": [1080, 1920], "16:9": [1920, 1080], "1:1": [1080, 1080], "4:5": [1080, 1350], "4:3": [1440, 1080], "3:4": [1080, 1440] };
const sizeOf = (s) => (typeof s === "string" ? (SIZES[s] ?? (/^(\d{2,4})x(\d{2,4})$/.exec(s) ? s.split("x").map(Number) : null)) : null);

/** A scene: the model's own code with `config` and `draw(k)`. */
async function sceneProgram({ code, images, clips }) {
  load("kit.js");
  load("sound.js");
  let made;
  try {
    // Sandboxed: this worker has no origin, storage or network.
    made = new Function(`${code}\n;return { config: typeof config === "undefined" ? {} : config, draw: typeof draw === "function" ? draw : null };`)();
  } catch (e) {
    throw new Error(`The scene code has an error: ${e.message}${lineOf(e)}`);
  }
  if (!made.draw) throw new Error("Define function draw(k) { … }.");
  const c = made.config;
  const [width, height] = sizeOf(c.size) ?? [c.width ?? 1080, c.height ?? 1920];
  const duration = clamp(Number(c.duration) || 0, 0, 180);
  if (c.three) self.THREE ??= await import(`${base}three.module.js`);
  const plan = Object.entries(c.media ?? {}).map(([key, m]) => {
    const clip = clips?.[m.file];
    if (!clip) throw new Error(`The file "${m.file}" isn't on this device.`);
    const from = m.from ?? 0, to = Math.min(m.to ?? clip.duration, clip.duration);
    return { key, file: m.file, from, to, at: m.at ?? 0, end: m.loop ? duration : Math.min(duration, (m.at ?? 0) + to - from), speed: 1, loop: Boolean(m.loop), volume: m.volume ?? 1 };
  });
  const now = {};
  return {
    width: even(clamp(width, 64, MAX_EDGE)), height: even(clamp(height, 64, MAX_EDGE)), fps: clamp(Number(c.fps) || 30, 10, 60), duration,
    sound: Boolean(c.music && c.music !== "none") || Boolean(c.sounds?.length) || plan.some((m) => clips[m.file].hasAudio && m.volume > 0),
    plan, mixing: {},
    kits: new Map(),
    async paint(canvas, t, report, frames) {
      let k = this.kits.get(canvas);
      if (!k) this.kits.set(canvas, (k = makeKit(canvas, this, (n) => now[n] ?? images?.[n])));
      for (const m of plan) now[m.key] = frames?.[m.key] ?? null;
      k.reset();
      k.time = t;
      k.report = report ?? null;
      const x = canvas.getContext("2d");
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, canvas.width, canvas.height);
      const s = canvas.width / this.width;
      x.setTransform(s, 0, 0, s, 0, 0);
      try {
        await made.draw(k);
      } catch (e) {
        throw new Error(`At ${t.toFixed(1)} s: ${e.message}${lineOf(e)}`);
      }
    },
    async pcm() {
      const [L, R] = makeMusic(c.music, duration, c.musicVolume ?? 0.5);
      addSounds([L, R], c.sounds);
      return [L, R];
    },
  };
}
const lineOf = (e) => {
  const m = /<anonymous>:(\d+):(\d+)/.exec(e.stack ?? "");
  return m ? ` (line ${Number(m[1]) - 2})` : "";
};

/** A recipe over the user's own files: parts in order, one size, words, captions, music. */
async function mediaProgram({ recipe: r, images, clips }) {
  load("kit.js");
  load("sound.js");
  const parts = [];
  let at = 0;
  for (const p of r.parts) {
    const clip = clips?.[p.file];
    if (!clip) throw new Error(`The file "${p.file}" isn't on this device. Attach it again.`);
    const from = clamp(p.from ?? 0, 0, clip.duration), to = clamp(p.to ?? clip.duration, 0, clip.duration);
    if (to - from < 0.05) throw new Error(`"${p.file}" is ${clip.duration.toFixed(1)} s long: from ${from} to ${to} leaves nothing.`);
    const speed = clamp(p.speed ?? 1, 0.25, 8);
    parts.push({ key: `p${parts.length}`, file: p.file, clip, from, to, speed, at, end: (at += (to - from) / speed), volume: p.volume ?? r.volume ?? 1 });
  }
  const duration = at;
  if (duration > 1200) throw new Error("The result would be longer than 20 minutes, too long for a phone or browser.");
  const first = parts.find((p) => p.clip.width)?.clip;
  const turned = r.rotate === 90 || r.rotate === 270;
  let [width, height] = sizeOf(r.size) ?? (first ? (turned ? [first.height, first.width] : [first.width, first.height]) : [1080, 1080]);
  const cap = Math.min(1, (r.max_edge ?? MAX_EDGE) / Math.max(width, height));
  width = even(width * cap);
  height = even(height * cap);
  const fade = r.fade ?? 0;
  const place = { top: 0.14, center: 0.5, bottom: 0.84 };
  return {
    width, height, fps: clamp(r.fps ?? 30, 5, 60), duration,
    audioOnly: !first,
    sound: Boolean(r.music) || parts.some((p) => p.clip.hasAudio && p.volume > 0),
    plan: parts.map(({ clip: _, ...p }) => p),
    mixing: { fade: Math.max(fade, r.audio_fade ?? 0), normalize: Boolean(r.normalize) },
    kits: new Map(),
    async paint(canvas, t, report, frames) {
      let k = this.kits.get(canvas);
      if (!k) this.kits.set(canvas, (k = makeKit(canvas, this, (n) => images?.[n])));
      const p = parts.find((x) => t < x.end) ?? parts[parts.length - 1];
      const frame = frames?.[p.key];
      k.reset();
      k.time = t;
      k.report = report ?? null;
      const x = canvas.getContext("2d"), s = canvas.width / width;
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = r.background ?? "#000";
      x.fillRect(0, 0, canvas.width, canvas.height);
      x.setTransform(s, 0, 0, s, 0, 0);
      if (frame) {
        const fw = turned ? frame.height : frame.width, fh = turned ? frame.width : frame.height;
        const put = (scale, filter) => {
          x.save();
          if (filter) x.filter = filter;
          if (r.brightness || r.contrast || r.saturation || r.grayscale) x.filter = `${filter ?? ""} brightness(${1 + (r.brightness ?? 0) / 100}) contrast(${1 + (r.contrast ?? 0) / 100}) saturate(${r.grayscale ? 0 : 1 + (r.saturation ?? 0) / 100})`;
          x.translate(width / 2, height / 2);
          if (r.rotate) x.rotate((r.rotate * Math.PI) / 180);
          if (r.mirror) x.scale(-1, 1);
          x.drawImage(frame, (-frame.width * scale) / 2, (-frame.height * scale) / 2, frame.width * scale, frame.height * scale);
          x.restore();
        };
        const cover = Math.max(width / fw, height / fh), contain = Math.min(width / fw, height / fh);
        const fit = r.fit ?? "cover";
        if (fit === "blur" && cover > contain * 1.01) {
          put(cover * 1.1, `blur(${Math.round(k.min * 0.03 * s)}px)`);
          x.fillStyle = "rgba(0,0,0,.25)";
          x.fillRect(0, 0, width, height);
        }
        put(fit === "cover" ? cover : contain);
      }
      if (r.logo && images?.[r.logo.image]) {
        const w = width * ((r.logo.width ?? 18) / 100), img = images[r.logo.image], h = (w * img.height) / img.width, m = k.min * 0.04;
        const c = r.logo.corner ?? "top-right";
        k.image(r.logo.image, c.includes("left") ? m : width - w - m, c.includes("top") ? m : height - h - m, w, h, { fit: "contain", alpha: r.logo.opacity ?? 1 });
      }
      for (const c of r.captions ?? []) {
        if (t < c.at || t >= c.to) continue;
        k.text(c.text, { y: height * 0.82, size: k.min * 0.055 * (r.caption_size ?? 1), color: r.caption_color ?? "#fff", ...(r.caption_style === "box" ? { bg: "rgba(0,0,0,.65)" } : { stroke: "#000" }), maxWidth: width * 0.88, lh: 1.35 });
      }
      for (const w of r.texts ?? []) {
        const a = w.at ?? 0, b = w.to ?? duration;
        if (t < a || t >= b) continue;
        k.text(w.text, { y: height * (place[w.position ?? "top"] ?? 0.14), size: k.min * 0.08 * (w.size ?? 1), color: w.color ?? "#fff", ...(w.background ? { bg: w.background } : { shadow: true }), anim: w.animation ?? "up", at: a, d: 0.45, out: b < duration ? b - 0.35 : undefined, maxWidth: width * 0.88 });
      }
      if (fade > 0) {
        const f = Math.max(clamp(1 - t / fade, 0, 1), clamp(1 - (duration - t) / fade, 0, 1));
        if (f > 0) { x.globalAlpha = f; x.fillStyle = "#000"; x.fillRect(0, 0, width, height); x.globalAlpha = 1; }
      }
    },
    async pcm() {
      return makeMusic(r.music, duration, r.music_volume ?? 0.25);
    },
  };
}

/** Plain JavaScript asked for by run_code. */
async function js({ code, files }) {
  let stdout = "";
  const say = (...a) => { if (stdout.length < 20_000) stdout += `${a.map((v) => (typeof v === "string" ? v : JSON.stringify(v, null, 1) ?? String(v))).join(" ")}\n`; };
  const made = [];
  const save = (name, data) => made.push({ name: String(name), data: data instanceof Uint8Array ? data : new TextEncoder().encode(typeof data === "string" ? data : JSON.stringify(data)) });
  try {
    const run = Object.getPrototypeOf(async () => {}).constructor;
    const out = await new run("console", "files", "save", code)({ log: say, info: say, warn: say, error: say, table: say }, files ?? {}, save);
    if (out !== undefined) say(out);
    return { stdout, made };
  } catch (e) {
    return { stdout, stderr: `${e.name}: ${e.message}${lineOf(e)}`, made };
  }
}

/* ------------------------------- Jobs ------------------------------- */

const OPS = {
  js,
  async open(job) {
    await loadFonts();
    program = job.recipe ? await mediaProgram(job) : await sceneProgram(job);
    const { width, height, fps, duration, sound, audioOnly, plan, mixing } = program;
    return { width, height, fps, duration, sound, audioOnly: Boolean(audioOnly), plan, mixing };
  },
  async canvas({ canvas }) { preview = canvas; },
  /** Draw moment t: on the player's canvas, or as a picture of its own (width given). */
  async paint({ t, width, height, report, frames }) {
    const items = report ? [] : null;
    if (!width) return void (await program.paint(preview, t, null, frames));
    if (spare?.width !== width || spare?.height !== height) spare = new OffscreenCanvas(width, height);
    await program.paint(spare, t, items, frames);
    for (const f of Object.values(frames ?? {})) f?.close?.();
    let flat = false;
    if (report) {
      const px = spare.getContext("2d").getImageData(0, 0, width, height).data;
      let lo = 765, hi = 0;
      for (let j = 0; j < px.length; j += 4 * 37) { const v = px[j] + px[j + 1] + px[j + 2]; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      flat = hi - lo < 24;
    }
    // A copy: the canvas keeps its size and its kit for the next frame.
    return { bitmap: await createImageBitmap(spare), items, flat };
  },
  async music() {
    const pcm = await program.pcm();
    return { pcm };
  },
};

self.onmessage = async (e) => {
  const { id, op, ...a } = e.data;
  if (op === "home") { base = a.base; return; }
  try {
    const r = (await OPS[op](a)) ?? {};
    self.postMessage({ id, ok: true, ...r }, [...(r.bitmap ? [r.bitmap] : []), ...(r.pcm ? r.pcm.map((c) => c.buffer) : [])]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
