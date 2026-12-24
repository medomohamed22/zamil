/*
 * The frame around Zamil Studio's worker: passes requests on, ends the worker when it hangs,
 * and is the player (picture, position, sound). The frame has no origin of its own.
 */
(() => {
  const base = new URL("./", location.href).href;
  const $ = (id) => document.getElementById(id);
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>',
    on: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12" stroke="currentColor" stroke-width="1.8" fill="none"/><path d="M4 9v6h4l5 4V5L8 9z"/></svg>',
    off: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="1.8"/></svg>',
  };
  /** Longest answer allowed before the worker counts as hung. */
  const QUIET = { open: 30_000, paint: 12_000, music: 60_000, js: 20_000 };
  let worker = null;
  let n = 0;
  const waiting = new Map();

  function start() {
    worker = new Worker(URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(`${base}worker.js`)})`], { type: "text/javascript" })));
    worker.postMessage({ op: "home", base });
    worker.onmessage = (e) => {
      const w = waiting.get(e.data.id);
      if (!w) return;
      w.end();
      const { id: _, ...r } = e.data;
      w.done(r);
    };
    worker.onerror = (e) => stop(e.message || "The worker failed.");
  }
  function stop(error) {
    worker?.terminate();
    worker = null;
    for (const w of [...waiting.values()]) { w.end(); w.done({ ok: false, error }); }
  }
  function ask(op, args = {}, transfer = []) {
    if (!worker) start();
    const id = ++n;
    return new Promise((done) => {
      const timer = setTimeout(() => stop("The code runs too long (an endless loop, or too much work per frame)."), QUIET[op] ?? 30_000);
      waiting.set(id, { done, end: () => { clearTimeout(timer); waiting.delete(id); } });
      worker.postMessage({ id, op, ...args }, transfer);
    });
  }

  /* ------------------------------ Player ------------------------------ */
  let film = null, info = null, playing = false, at = 0, began = 0, busy = false, wanted = null, raf = 0;
  let audio = null, node = null, buffer = null, muted = false;
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  function show() {
    $("play").innerHTML = playing ? ICON.pause : ICON.play;
    $("mute").innerHTML = muted ? ICON.off : ICON.on;
    $("mute").style.visibility = info?.sound ? "visible" : "hidden";
    $("time").textContent = `${clock(at)} / ${clock(info?.duration ?? 0)}`;
    if (document.activeElement !== $("seek") || playing) $("seek").value = String(Math.round((at / (info?.duration || 1)) * 1000));
  }
  async function draw(t) {
    if (busy) { wanted = t; return; }
    busy = true;
    try {
      await film.paint(t);
    } catch (e) {
      pause();
      parent.postMessage({ studio: 1, error: e.message }, "*");
      return;
    } finally {
      busy = false;
    }
    if (wanted !== null) { const w = wanted; wanted = null; void draw(w); }
  }
  function sound() {
    node?.stop();
    node = null;
    if (!playing || !buffer) return;
    node = audio.createBufferSource();
    node.buffer = buffer;
    const g = audio.createGain();
    g.gain.value = muted ? 0 : 1;
    node.gain_ = g;
    node.connect(g).connect(audio.destination);
    node.start(0, at);
  }
  function tick() {
    if (!playing) return;
    at = (performance.now() - began) / 1000;
    if (at >= info.duration) { at = info.duration - 0.001; pause(); void draw(at); return; }
    if (!busy) void draw(at);
    show();
    raf = requestAnimationFrame(tick);
  }
  async function play() {
    if (!info?.duration) return;
    if (at >= info.duration - 0.05) at = 0;
    if (info.sound && !buffer) {
      audio ??= new AudioContext({ sampleRate: 44100 });
      const pcm = await film.pcm();
      if (pcm) { buffer = audio.createBuffer(2, pcm[0].length, 44100); pcm.forEach((c, i) => buffer.copyToChannel(c, i)); }
    }
    void audio?.resume();
    playing = true;
    began = performance.now() - at * 1000;
    sound();
    tick();
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(raf);
    node?.stop();
    node = null;
    show();
  }
  $("play").onclick = $("stage").onclick = () => (playing ? pause() : void play());
  $("mute").onclick = () => { muted = !muted; if (node) node.gain_.gain.value = muted ? 0 : 1; show(); };
  $("seek").oninput = () => {
    const was = playing;
    if (was) pause();
    at = (Number($("seek").value) / 1000) * info.duration;
    void draw(at);
    show();
  };

  async function player(job) {
    pause();
    stop("replaced");
    buffer = null;
    busy = false;
    wanted = null;
    at = 0;
    document.body.className = "empty";
    $("stage").innerHTML = "";
    film = await window.openStudio(job, ask);
    const r = (info = film.info);
    if (r.audioOnly) { document.body.className = ""; show(); return r; }
    const c = document.createElement("canvas");
    const s = Math.min(1, 1080 / Math.max(r.width, r.height));
    c.width = Math.round(r.width * s);
    c.height = Math.round(r.height * s);
    $("stage").append(c);
    document.body.className = r.duration ? "" : "still";
    const off = c.transferControlToOffscreen();
    await ask("canvas", { canvas: off }, [off]);
    // A moment in, when there is something to see.
    at = 0;
    await draw(r.duration ? Math.min(r.duration * 0.3, 1.5) : 0);
    show();
    return r;
  }

  addEventListener("message", async (e) => {
    if (e.source !== parent || !e.data || typeof e.data.op !== "string") return;
    const { id, op, ...a } = e.data;
    const progress = (p) => parent.postMessage({ studio: 1, id, progress: p }, "*");
    let r;
    try {
      if (op === "player") r = await player(a);
      else if (op === "pause") { pause(); return; }
      else if (op === "stop") { stop("stopped"); return; }
      else if (op === "js") r = await ask("js", a);
      else if (op === "cutout") r = await window.cutOut(a);
      else if (op === "look") r = await window.lookAt(a, ask);
      else if (op === "check") r = await (await window.openStudio(a, ask)).check();
      else if (["video", "gif", "sound", "picture"].includes(op)) {
        pause();
        r = await film[op](a, progress);
      } else return;
    } catch (err) {
      r = { ok: false, error: String(err?.message ?? err) };
    }
    const { plan: _p, mixing: _m, ...rest } = r;
    parent.postMessage({ studio: 1, ok: true, ...rest, id }, "*");
  });
  show();
  parent.postMessage({ studio: 1, ready: true }, "*");
})();
