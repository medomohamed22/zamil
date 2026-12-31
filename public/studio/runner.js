/*
 * The frame around Zamil Studio's worker: passes requests on, ends the worker when it hangs,
 * and is the player (picture, position, sound). The frame has no origin of its own.
 */
(() => {
  const base = new URL("./", location.href).href;
  const $ = (id) => document.getElementById(id);
  const svg = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
  const line = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  const ICON = {
    play: svg('<path d="M8 5.2c0-.9 1-1.5 1.8-1l10 6.3c.8.5.8 1.6 0 2.1l-10 6.3c-.8.5-1.8-.1-1.8-1z"/>'),
    pause: svg('<rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/>'),
    again: svg(`<path ${line} d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4v3.6h3.6"/>`),
    on: svg(`<path d="M4 9.4v5.2c0 .5.4.9.9.9h2.8l4 3.5c.6.5 1.4.1 1.4-.7V5.7c0-.8-.8-1.2-1.4-.7l-4 3.500H4.900c-.5 0-.9.4-.9.900z"/><path ${line} d="M16.3 9.200a4 4 0 0 1 0 5.600M18.9 6.800a7.5 7.5 0 0 1 0 10.4"/>`),
    off: svg(`<path d="M4 9.400v5.200c0 .5.4.900.9.900h2.800l4 3.500c.600.5 1.4.100 1.4-.700V5.700c0-.800-.800-1.2-1.4-.700l-4 3.500H4.900c-.500 0-.900.4-.900.900z"/><path ${line} d="M16.5 9.700l4.6 4.600M21.1 9.700l-4.6 4.6"/>`),
    loop: svg(`<path ${line} d="M7 5.500h9a4 4 0 0 1 4 4v1M17 18.500H8a4 4 0 0 1-4-4v-1M9.5 2.800L6.8 5.500l2.7 2.700M14.5 21.200l2.7-2.7-2.7-2.7"/>`),
    full: svg(`<path ${line} d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>`),
    small: svg(`<path ${line} d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>`),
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
  let audio = null, node = null, gain = null, buffer = null, muted = false, volume = 1, rate = 1, loop = false, full = false;
  let screen = null, hide = 0, glowAt = 0, glowLater = 0, dragging = false;
  const SPEEDS = [1, 1.5, 2, 0.5];
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const ended = () => Boolean(info?.duration) && at >= info.duration - 0.05;
  const put = (id, html) => { if ($(id).dataset.is !== html) { $(id).innerHTML = html; $(id).dataset.is = html; } };
  function show() {
    const d = info?.duration || 0;
    const part = d ? Math.min(1, at / d) : 0;
    document.body.classList.toggle("playing", playing);
    const icon = playing ? ICON.pause : ended() ? ICON.again : ICON.play;
    put("play", icon);
    put("big", ended() ? ICON.again : ICON.play);
    for (const b of ["play", "big"]) $(b).setAttribute("aria-label", playing ? "Pause" : ended() ? "Replay" : "Play");
    put("mute", muted || !volume ? ICON.off : ICON.on);
    put("full", full ? ICON.small : ICON.full);
    $("sound").style.display = info?.sound ? "" : "none";
    put("time", `${clock(at)} <small>/ ${clock(d)}</small>`);
    $("done").style.width = $("knob").style.left = $("tip").style.left = `${part * 100}%`;
    $("tip").textContent = clock(at);
    $("seek").setAttribute("aria-valuemax", String(Math.round(d)));
    $("seek").setAttribute("aria-valuenow", String(Math.round(at)));
    $("seek").setAttribute("aria-valuetext", `${clock(at)} of ${clock(d)}`);
  }
  /** Controls stay while paused and leave a moment after the last touch while it plays. */
  function awake() {
    document.body.classList.remove("quiet");
    clearTimeout(hide);
    if (playing && !document.body.classList.contains("audio")) hide = setTimeout(() => playing && !dragging && document.body.classList.add("quiet"), 2200);
  }
  function flash(html) {
    const f = $("flash");
    f.innerHTML = html;
    f.classList.remove("go");
    void f.offsetWidth;
    f.classList.add("go");
  }
  /** The light around the picture. */
  function glow(force) {
    const now = performance.now();
    if (!screen) return;
    clearTimeout(glowLater);
    // Not more than six times a second, and always once after the last frame.
    if (!force && now - glowAt < 160) { glowLater = setTimeout(() => glow(true), 170); return; }
    glowAt = now;
    // No picture yet, or a browser that can't read it back: the frame stays dark.
    try { $("glow").getContext("2d").drawImage(screen, 0, 0, 32, 32); } catch { /* fine */ }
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
    requestAnimationFrame(() => glow());
    if (wanted !== null) { const w = wanted; wanted = null; void draw(w); }
  }
  const level = () => { if (gain) gain.gain.value = muted ? 0 : volume; };
  function silence() {
    try { node?.stop(); } catch { /* never started */ }
    node = null;
  }
  function sound() {
    silence();
    if (!playing || !buffer) return;
    node = audio.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = rate;
    gain = audio.createGain();
    level();
    node.connect(gain).connect(audio.destination);
    node.start(0, at);
  }
  const mark = () => { began = performance.now() - (at * 1000) / rate; };
  function tick() {
    if (!playing) return;
    at = ((performance.now() - began) / 1000) * rate;
    if (at >= info.duration) {
      if (loop) { at = 0; mark(); sound(); }
      else { at = info.duration; pause(); void draw(info.duration - 0.001); return; }
    }
    if (!busy) void draw(at);
    show();
    raf = requestAnimationFrame(tick);
  }
  async function play() {
    if (!info?.duration || playing) return;
    if (ended()) at = 0;
    if (info.sound && !buffer) {
      document.body.classList.add("wait");
      try {
        audio ??= new AudioContext({ sampleRate: 44100 });
        const pcm = await film.pcm();
        if (pcm) { buffer = audio.createBuffer(2, pcm[0].length, 44100); pcm.forEach((c, i) => buffer.copyToChannel(c, i)); }
      } finally {
        document.body.classList.remove("wait");
      }
    }
    void audio?.resume();
    playing = true;
    mark();
    sound();
    tick();
    awake();
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(raf);
    silence();
    show();
    awake();
  }
  function go(t) {
    if (!info?.duration) return;
    at = Math.max(0, Math.min(info.duration, t));
    mark();
    if (playing) sound();
    void draw(Math.min(at, info.duration - 0.001));
    show();
    awake();
  }
  const toggle = () => { if (playing) { pause(); flash(ICON.pause); } else void play(); };
  const quietly = () => { muted = !muted; if (!muted && !volume) volume = 1; $("volume").value = String(muted ? 0 : volume * 100); level(); show(); awake(); };
  const wide = () => parent.postMessage({ studio: 1, full: !full }, "*");
  const repeat = () => { loop = !loop; $("loop").setAttribute("aria-pressed", String(loop)); awake(); };

  $("loop").innerHTML = ICON.loop;
  $("play").onclick = $("big").onclick = toggle;
  $("mute").onclick = quietly;
  $("full").onclick = wide;
  $("loop").onclick = repeat;
  $("volume").oninput = () => { volume = Number($("volume").value) / 100; muted = !volume; level(); show(); awake(); };
  $("speed").onclick = () => {
    rate = SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length];
    $("speed").textContent = `${rate}×`;
    mark();
    if (playing) sound();
    awake();
  };

  // One tap plays or pauses; two taps on a side go 3 seconds back or on. On a phone, a tap while
  // the controls are hidden brings them back first.
  let tapped = 0, tapSide = 0;
  $("stage").onclick = (e) => {
    if (!info?.duration) return;
    const side = e.clientX < innerWidth * 0.35 ? -1 : e.clientX > innerWidth * 0.65 ? 1 : 0;
    const again = side && side === tapSide && e.timeStamp - tapped < 320;
    tapped = e.timeStamp;
    tapSide = side;
    if (again) {
      if (!playing) void play();
      go(at + side * 3);
      flash(side > 0 ? "+3s" : "−3s");
      return;
    }
    if (e.pointerType === "touch" && playing && document.body.classList.contains("quiet")) return awake();
    toggle();
  };
  addEventListener("pointermove", (e) => e.pointerType !== "touch" && info && awake());

  let was = false;
  const point = (e) => { const r = $("seek").getBoundingClientRect(); go(((e.clientX - r.left) / r.width) * info.duration); };
  $("seek").onpointerdown = (e) => {
    if (!info?.duration) return;
    dragging = true;
    was = playing;
    if (was) pause();
    $("seek").setPointerCapture(e.pointerId);
    $("seek").classList.add("drag");
    point(e);
  };
  $("seek").onpointermove = (e) => dragging && point(e);
  $("seek").onpointerup = $("seek").onpointercancel = () => {
    if (!dragging) return;
    dragging = false;
    $("seek").classList.remove("drag");
    if (was && !ended()) void play();
  };
  addEventListener("keydown", (e) => {
    if (!info?.duration || e.ctrlKey || e.metaKey || e.altKey || e.target === $("volume")) return;
    const onButton = e.target instanceof HTMLButtonElement;
    const act = { ArrowLeft: () => go(at - 3), ArrowRight: () => go(at + 3), Home: () => go(0), End: () => go(info.duration), m: quietly, f: wide, l: repeat, k: toggle, ...(onButton ? {} : { " ": toggle }) }[e.key];
    if (e.key === "Escape" && full) return wide();
    if (!act) return;
    e.preventDefault();
    act();
  });

  async function player({ name, full: big, ...job }) {
    pause();
    stop("replaced");
    buffer = null;
    busy = false;
    wanted = null;
    at = 0;
    screen = null;
    full = Boolean(big);
    document.body.className = "empty";
    $("stage").innerHTML = "";
    $("title").textContent = name ?? "";
    film = await window.openStudio(job, ask);
    const r = (info = film.info);
    if (r.audioOnly) { document.body.className = "audio"; show(); return r; }
    const c = document.createElement("canvas");
    const s = Math.min(1, 1080 / Math.max(r.width, r.height));
    c.width = Math.round(r.width * s);
    c.height = Math.round(r.height * s);
    $("stage").append(c);
    const off = c.transferControlToOffscreen();
    await ask("canvas", { canvas: off }, [off]);
    screen = c;
    // A moment in, when there is something to see.
    await draw(r.duration ? Math.min(r.duration * 0.3, 1.5) : 0);
    document.body.className = r.duration ? "" : "still";
    setTimeout(() => glow(true), 60);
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
      else if (op === "full") { full = Boolean(a.on); show(); return; }
      else if (op === "stop") { stop("stopped"); return; }
      else if (op === "js") r = await ask("js", a);
      else if (op === "cutout") r = await window.cutOut(a);
      else if (op === "touchOpen") r = await window.touchOpen(a);
      else if (op === "touchAt") r = await window.touchAt(a);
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
