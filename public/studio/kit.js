/*
 * Drawing kit for Zamil Studio scenes. A scene is a function of time: the same t always
 * gives the same picture, so the preview, the check and the exported video are identical.
 */
/* global self, Path2D, OffscreenCanvas */
(() => {
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const ease = {
    linear: (p) => p,
    in: (p) => p * p * p,
    out: (p) => 1 - (1 - p) ** 3,
    inOut: (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2),
    back: (p) => 1 + 2.70158 * (p - 1) ** 3 + 1.70158 * (p - 1) ** 2,
    elastic: (p) => (p === 0 || p === 1 ? p : 2 ** (-10 * p) * Math.sin(((p * 10 - 0.75) * 2 * Math.PI) / 3) + 1),
    bounce: (p) => {
      const n = 7.5625, d = 2.75;
      if (p < 1 / d) return n * p * p;
      if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
      if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
      return n * (p -= 2.625 / d) * p + 0.984375;
    },
  };
  const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;
  const LTR = /[A-Za-z0-9]/;
  const FONTS = { cairo: "Cairo", tajawal: "Tajawal", amiri: "Amiri", inter: "Inter, Cairo, sans-serif", serif: "Playfair, Amiri, serif", mono: "monospace" };

  function rng(seed) {
    let a = (typeof seed === "string" ? [...seed].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) : seed | 0) || 1;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** The kit for one scene. `media(name)` gives an image or the current frame of a clip. */
  self.makeKit = (canvas, size, media) => {
    let ctx = canvas.getContext("2d");
    const W = size.width, H = size.height;
    const layers = [];
    let depth = 0;
    let shift = 0; // start of the shot being drawn
    let alpha = 1;
    const k = {
      w: W, h: H, cx: W / 2, cy: H / 2, min: Math.min(W, H), time: 0, dur: size.duration,
      get ctx() { return ctx; },
      /** Seconds since the start of the current shot (or of the scene). */
      get t() { return k.time - shift; },
      clamp, lerp, ease, rand: rng,
      report: null,
    };
    const E = (e) => (typeof e === "function" ? e : ease[e] || ease.out);
    /** 0→1 while t goes from a to b. */
    k.p = (a, b, e = "out") => E(e)(clamp((k.t - a) / Math.max(1e-6, b - a)));
    k.mix = (from, to, a, b, e) => lerp(from, to, k.p(a, b, e));

    k.with = (o, fn) => {
      const { x = 0, y = 0, scale = 1, rotate = 0, alpha: al = 1, ox = W / 2, oy = H / 2, sx = scale, sy = scale } = o;
      if (al <= 0.001) return;
      const before = alpha;
      ctx.save();
      ctx.translate(x + ox, y + oy);
      if (rotate) ctx.rotate((rotate * Math.PI) / 180);
      ctx.scale(sx, sy);
      ctx.translate(-ox, -oy);
      alpha *= al;
      ctx.globalAlpha = alpha;
      fn(k);
      alpha = before;
      ctx.restore();
    };

    /** Draw only between two times; t starts at 0 inside. */
    k.shot = (from, to, fn, o = {}) => {
      const t = k.t;
      if (t < from || t >= to) return;
      const d = Math.min(o.d ?? 0.5, (to - from) / 2);
      const kin = o.in ?? "fade", kout = o.out ?? "fade";
      const pi = kin === "none" ? 1 : ease.out(clamp((t - from) / d));
      const po = kout === "none" || (to >= k.dur - 0.02 && !o.out) ? 0 : ease.in(clamp((t - (to - d)) / d));
      const run = () => {
        const old = shift;
        shift += from;
        fn(k);
        shift = old;
      };
      if (pi >= 1 && po <= 0) return void run();
      // Drawn on its own layer first, so things that overlap fade as one picture.
      const host = ctx, hostAlpha = alpha;
      const layer = (layers[depth] ??= new OffscreenCanvas(canvas.width, canvas.height));
      depth++;
      const lx = layer.getContext("2d");
      lx.setTransform(1, 0, 0, 1, 0, 0);
      lx.clearRect(0, 0, layer.width, layer.height);
      lx.setTransform(host.getTransform());
      ctx = lx;
      alpha = 1;
      const quiet = k.report;
      k.report = null;
      ctx.save();
      run();
      ctx.restore();
      k.report = quiet;
      ctx = host;
      alpha = hostAlpha;
      depth--;
      const kind = pi < 1 ? kin : kout;
      const p = pi < 1 ? pi : 1 - po;
      const q = 1 - p, dir = pi < 1 ? 1 : -1;
      const cw = canvas.width, ch = canvas.height;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = hostAlpha * (kind === "wipe" || kind === "circle" ? 1 : p);
      let dx = 0, dy = 0, s = 1;
      if (kind === "up") dy = q * ch * 0.12 * dir;
      else if (kind === "down") dy = -q * ch * 0.12 * dir;
      else if (kind === "left") dx = q * cw * 0.25 * dir;
      else if (kind === "right") dx = -q * cw * 0.25 * dir;
      else if (kind === "zoom") s = 1 - q * 0.18 * dir;
      if (kind === "wipe") { ctx.beginPath(); ctx.rect(dir > 0 ? 0 : cw * q, 0, cw * p, ch); ctx.clip(); }
      if (kind === "circle") { ctx.beginPath(); ctx.arc(cw / 2, ch / 2, Math.hypot(cw, ch) * 0.52 * p, 0, 7); ctx.clip(); }
      ctx.translate(cw / 2 + dx, ch / 2 + dy);
      ctx.scale(s, s);
      ctx.drawImage(layer, -cw / 2, -ch / 2);
      ctx.restore();
    };

    const paint = (fill, x, y, w, h) => {
      if (!Array.isArray(fill)) return fill;
      // ["#a", "#b", angle?]
      const angle = typeof fill[fill.length - 1] === "number" ? fill[fill.length - 1] : 90;
      const colors = fill.filter((c) => typeof c === "string");
      const r = (angle * Math.PI) / 180, l = (Math.abs(Math.cos(r)) * w + Math.abs(Math.sin(r)) * h) / 2;
      const g = ctx.createLinearGradient(x + w / 2 - Math.cos(r) * l, y + h / 2 - Math.sin(r) * l, x + w / 2 + Math.cos(r) * l, y + h / 2 + Math.sin(r) * l);
      colors.forEach((c, i) => g.addColorStop(colors.length < 2 ? 0 : i / (colors.length - 1), c));
      return g;
    };
    const styled = (o, box, draw) => {
      if ((o.alpha ?? 1) <= 0.001) return;
      ctx.save();
      ctx.globalAlpha = alpha * (o.alpha ?? 1);
      if (o.rotate || (o.scale ?? 1) !== 1) {
        ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
        if (o.rotate) ctx.rotate((o.rotate * Math.PI) / 180);
        ctx.scale(o.scale ?? 1, o.scale ?? 1);
        ctx.translate(-box.x - box.w / 2, -box.y - box.h / 2);
      }
      const shadow = () => {
        if (!o.shadow) return;
        ctx.shadowColor = typeof o.shadow === "string" ? o.shadow : "rgba(0,0,0,.35)";
        ctx.shadowBlur = o.blur ?? k.min * 0.04;
        ctx.shadowOffsetY = o.dy ?? k.min * 0.012;
      };
      draw(shadow);
      ctx.restore();
    };
    const fillStroke = (o, box, path, shadow) => {
      if (o.fill !== undefined || o.stroke === undefined) {
        shadow();
        ctx.fillStyle = paint(o.fill ?? "#fff", box.x, box.y, box.w, box.h);
        path ? ctx.fill(path) : ctx.fill();
        ctx.shadowColor = "transparent";
      }
      if (o.stroke !== undefined) {
        ctx.strokeStyle = paint(o.stroke, box.x, box.y, box.w, box.h);
        ctx.lineWidth = o.lw ?? k.min * 0.006;
        ctx.lineCap = ctx.lineJoin = "round";
        if (o.progress !== undefined) {
          const len = o.len ?? 2 * (box.w + box.h);
          ctx.setLineDash([len * clamp(o.progress), len * 2]);
        }
        path ? ctx.stroke(path) : ctx.stroke();
      }
    };

    k.rect = (x, y, w, h, o = {}) => {
      if (o.center) { x -= w / 2; y -= h / 2; }
      const box = { x, y, w, h };
      styled(o, box, (shadow) => {
        ctx.beginPath();
        ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.min(o.r ?? 0, Math.abs(w) / 2, Math.abs(h) / 2));
        fillStroke(o, box, null, shadow);
      });
    };
    k.circle = (x, y, r, o = {}) => {
      if (r <= 0) return;
      const box = { x: x - r, y: y - r, w: 2 * r, h: 2 * r };
      styled(o, box, (shadow) => {
        ctx.beginPath();
        ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (o.progress ?? 1));
        fillStroke({ ...o, progress: undefined }, box, null, shadow);
      });
    };
    /** Points [[x,y],…]; progress draws it gradually; smooth: true for curves. */
    k.line = (pts, o = {}) => {
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      const len = pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0) * 1.08;
      styled(o, box, (shadow) => {
        ctx.beginPath();
        pts.forEach((p, i) => {
          if (!i) ctx.moveTo(...p);
          else if (!o.smooth) ctx.lineTo(...p);
          else {
            const m = (pts[i - 1][0] + p[0]) / 2;
            ctx.bezierCurveTo(m, pts[i - 1][1], m, p[1], p[0], p[1]);
          }
        });
        fillStroke({ stroke: "#fff", lw: k.min * 0.008, ...o, fill: undefined, len }, box, null, shadow);
      });
    };
    /** SVG path data, drawn at x,y; vb is the size it was made for (24 for icons). */
    k.path = (d, x, y, s, o = {}) => {
      const vb = o.vb ?? 24;
      styled(o, { x: x - s / 2, y: y - s / 2, w: s, h: s }, (shadow) => {
        ctx.translate(x - s / 2, y - s / 2);
        ctx.scale(s / vb, s / vb);
        const lw = o.lw ? (o.lw * vb) / s : 2;
        fillStroke({ stroke: o.fill === undefined ? "#fff" : undefined, ...o, lw, len: o.len ?? vb * 5 }, { x: 0, y: 0, w: vb, h: vb }, new Path2D(d), shadow);
      });
    };

    /** Background: a colour, ["#a","#b",angle], or {kind: mesh|grid|dots|stars|rays, colors, color, base}. */
    k.bg = (b) => {
      const o = typeof b === "string" || Array.isArray(b) ? { base: b } : b;
      const g = o.gap ?? k.min / 14;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = paint(o.base ?? o.colors?.[0] ?? "#0a0a0f", 0, 0, W, H);
      ctx.fillRect(0, 0, W, H);
      const time = k.time;
      if (o.kind === "mesh") {
        const r = rng(o.seed ?? 5);
        (o.colors ?? ["#6d28d9", "#0ea5e9", "#ec4899"]).forEach((c, i) => {
          const x = W * (0.5 + 0.42 * Math.sin(time * 0.35 + i * 2.1 + r() * 6)), y = H * (0.5 + 0.42 * Math.cos(time * 0.28 + i * 1.7 + r() * 6));
          const rad = Math.max(W, H) * 0.55;
          const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
          grad.addColorStop(0, c);
          grad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.globalAlpha = alpha * 0.55;
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, W, H);
        });
      } else if (o.kind === "grid" || o.kind === "dots") {
        ctx.globalAlpha = alpha * (o.alpha ?? 0.14);
        ctx.strokeStyle = ctx.fillStyle = o.color ?? "#fff";
        ctx.lineWidth = k.min * 0.0015;
        const off = (time * (o.speed ?? 0.25) * g) % g;
        for (let x = -g + off; x < W + g; x += g) {
          if (o.kind === "grid") { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); continue; }
          for (let y = -g + off; y < H + g; y += g) { ctx.beginPath(); ctx.arc(x, y, k.min * 0.0035, 0, 7); ctx.fill(); }
        }
        if (o.kind === "grid") for (let y = -g + off; y < H + g; y += g) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      } else if (o.kind === "stars") {
        const r = rng(o.seed ?? 9);
        ctx.fillStyle = o.color ?? "#fff";
        for (let i = 0; i < (o.count ?? 90); i++) {
          const depthI = 0.3 + r() * 0.7, x = r() * W, y = (r() * H + time * H * 0.02 * depthI) % H;
          ctx.globalAlpha = alpha * depthI * (0.5 + 0.5 * Math.sin(time * 2 + r() * 6));
          ctx.beginPath(); ctx.arc(x, y, depthI * k.min * 0.003, 0, 7); ctx.fill();
        }
      } else if (o.kind === "rays") {
        ctx.translate(o.x ?? W / 2, o.y ?? H / 2);
        ctx.rotate(time * 0.12);
        ctx.fillStyle = o.color ?? "#fff";
        ctx.globalAlpha = alpha * (o.alpha ?? 0.07);
        for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 2, -W * 0.22); ctx.lineTo(W * 2, W * 0.22); ctx.fill(); }
      }
      ctx.restore();
    };

    /* ------------------------------ Text ------------------------------ */
    const setFont = (o, px) => {
      ctx.font = `${o.italic ? "italic " : ""}${o.weight ?? 700} ${px}px ${FONTS[o.font] ?? o.font ?? "Cairo"}`;
    };
    const wrap = (str, max) => {
      const out = [];
      for (const para of String(str).split("\n")) {
        let line = [];
        for (const word of para.split(/\s+/).filter(Boolean)) {
          if (line.length && ctx.measureText([...line, word].join(" ")).width > max) { out.push(line); line = [word]; }
          else line.push(word);
        }
        out.push(line);
      }
      return out;
    };
    /** Words in the order they are seen: in Arabic lines, English and numbers stay together. */
    const chunks = (words, rtl) => {
      if (!rtl) return words;
      const out = [];
      for (const w of words) {
        const l = !RTL.test(w) && LTR.test(w);
        const last = out[out.length - 1];
        if (l && last?.l) last.s += ` ${w}`;
        else out.push({ s: w, l });
      }
      return out.map((c) => c.s);
    };
    /**
     * Text centred on x,y. anim: none|fade|up|words|pop|type|wipe, starting at `at` for `d` seconds.
     * out: time it leaves. Returns its box.
     */
    k.text = (str, o = {}) => {
      str = String(str ?? "");
      const x = o.x ?? W / 2, y = o.y ?? H / 2, align = o.align ?? "center";
      const max = o.maxWidth ?? (align === "center" ? Math.min(2 * Math.min(x, W - x), W) * 0.94 : (align === "right" ? x : W - x) * 0.96);
      let px = o.size ?? k.min * 0.08;
      ctx.save();
      const rtl = (o.dir ?? (RTL.test(str) ? "rtl" : "ltr")) === "rtl";
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.textBaseline = "middle";
      if (o.spacing && !rtl) ctx.letterSpacing = `${o.spacing}px`;
      let lines;
      for (let i = 0; i < 12; i++) {
        setFont(o, px);
        lines = wrap(str, max);
        const wide = Math.max(...lines.map((l) => ctx.measureText(l.join(" ")).width));
        if (wide <= max * 1.01 && (!o.maxLines || lines.length <= o.maxLines) && (!o.maxHeight || lines.length * px * (o.lh ?? 1.4) <= o.maxHeight)) break;
        px *= 0.92;
      }
      const lh = px * (o.lh ?? 1.4), total = lh * lines.length;
      const widths = lines.map((l) => ctx.measureText(l.join(" ")).width);
      const w = Math.max(...widths, 1);
      const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
      const box = { x: left, y: y - total / 2, w, h: total, size: px };
      const at = o.at ?? 0, d = o.d ?? 0.6, anim = o.anim ?? "none";
      const gone = o.out === undefined ? 0 : clamp((k.t - o.out) / 0.35);
      const p0 = anim === "none" ? 1 : clamp((k.t - at) / d);
      const base = alpha * (o.alpha ?? 1) * (1 - gone);
      if (base <= 0.001 || (p0 <= 0 && anim !== "words")) { ctx.restore(); return box; }
      ctx.translate(x, y);
      const pop = anim === "pop" ? Math.max(0.001, ease.back(p0)) : 1;
      if (o.rotate) ctx.rotate((o.rotate * Math.PI) / 180);
      ctx.scale((o.scale ?? 1) * pop, (o.scale ?? 1) * pop);
      ctx.translate(-x, -y + (anim === "up" ? (1 - ease.out(p0)) * px * 0.8 : 0));
      if (o.bg) {
        const pad = o.pad ?? px * 0.4;
        ctx.globalAlpha = base * (anim === "none" ? 1 : ease.out(p0));
        ctx.fillStyle = paint(o.bg, box.x - pad, box.y, w + 2 * pad, total);
        ctx.beginPath();
        ctx.roundRect(box.x - pad * 1.4, box.y - pad * 0.35, w + pad * 2.8, total + pad * 0.7, Math.min(o.r ?? px * 0.5, total / 2 + pad * 0.35));
        ctx.fill();
      }
      if (anim === "wipe" || anim === "type") {
        ctx.beginPath();
        const steps = anim === "type" ? Math.max(1, str.length) : 0;
        const p = steps ? Math.ceil(p0 * steps) / steps : ease.inOut(p0);
        // Line after line, from the side the language starts.
        lines.forEach((_, i) => {
          const lp = clamp(p * lines.length - i), lw = widths[i] * 1.06 + px * 0.2;
          const lx = align === "center" ? x - lw / 2 : align === "right" ? x - lw : x;
          ctx.rect(rtl ? lx + lw * (1 - lp) : lx, box.y + i * lh - lh * 0.1, lw * lp, lh * 1.2);
        });
        ctx.clip();
      }
      if (o.shadow) { ctx.shadowColor = typeof o.shadow === "string" ? o.shadow : "rgba(0,0,0,.5)"; ctx.shadowBlur = px * 0.25; ctx.shadowOffsetY = px * 0.05; }
      const put = (s, sx, sy, a) => {
        if (a <= 0.001) return;
        ctx.globalAlpha = base * a;
        if (o.stroke) { ctx.lineJoin = "round"; ctx.lineWidth = o.lw ?? px * 0.12; ctx.strokeStyle = o.stroke; ctx.strokeText(s, sx, sy); }
        ctx.fillStyle = paint(o.color ?? "#fff", box.x, box.y, w, total);
        ctx.fillText(s, sx, sy);
      };
      let n = 0;
      lines.forEach((words, i) => {
        const ly = box.y + lh * (i + 0.5);
        if (anim !== "words") {
          ctx.textAlign = align;
          put(words.join(" "), x, ly, anim === "fade" || anim === "up" || anim === "pop" ? clamp(p0 * 1.6) : 1);
          return;
        }
        const space = ctx.measureText(" ").width, parts = chunks(words, rtl);
        const lw = parts.reduce((s, c) => s + ctx.measureText(c).width, 0) + space * (parts.length - 1);
        let cur = align === "center" ? x - lw / 2 : align === "right" ? x - lw : x;
        if (rtl) cur += lw;
        ctx.textAlign = rtl ? "right" : "left";
        for (const c of parts) {
          const q = clamp((k.t - at - n++ * (o.stagger ?? 0.09)) / d);
          const cw = ctx.measureText(c).width;
          put(c, cur, ly + (1 - ease.back(q)) * px * 0.7, clamp(q * 1.8));
          cur += rtl ? -(cw + space) : cw + space;
        }
      });
      if (k.report && base > 0.6 && (anim === "none" || p0 >= 1)) {
        const m = ctx.getTransform(), sc = canvas.width / W;
        const a = m.transformPoint({ x: box.x, y: box.y }), b = m.transformPoint({ x: box.x + w, y: box.y + total });
        k.report.push({ text: str.slice(0, 40), x1: Math.min(a.x, b.x) / sc, y1: Math.min(a.y, b.y) / sc, x2: Math.max(a.x, b.x) / sc, y2: Math.max(a.y, b.y) / sc, size: px });
      }
      ctx.restore();
      return box;
    };
    k.emoji = (e, x, y, s, o = {}) => styled(o, { x: x - s / 2, y: y - s / 2, w: s, h: s }, () => {
      ctx.font = `${s}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText(e, x, y);
    });
    /** 0 → value while t goes from a to b, as text with thousands separators. */
    k.count = (value, a, b, o = {}) => {
      const v = (o.from ?? 0) + (value - (o.from ?? 0)) * k.p(a, b, o.ease ?? "out");
      const d = o.decimals ?? 0;
      return `${o.prefix ?? ""}${v.toFixed(d).replace(/\B(?=(\d{3})+(?!\d)(?=\.|$))/g, ",")}${o.suffix ?? ""}`;
    };

    /* -------------------------- Pictures, clips -------------------------- */
    k.image = (name, x, y, w, h, o = {}) => {
      const img = media(name);
      if (!img) return;
      const iw = img.displayWidth ?? img.width, ih = img.displayHeight ?? img.height;
      if (o.center) { x -= w / 2; y -= h / 2; }
      const z = o.zoom ?? 1;
      const s = (o.fit === "contain" ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih)) * z;
      styled(o, { x, y, w, h }, (shadow) => {
        if (o.shadow) { shadow(); ctx.fillStyle = "#000"; ctx.beginPath(); ctx.roundRect(x, y, w, h, o.r ?? 0); ctx.fill(); ctx.shadowColor = "transparent"; }
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, o.r ?? 0);
        ctx.clip();
        const ax = o.ax ?? 0.5, ay = o.ay ?? 0.5;
        ctx.drawImage(img, x + (w - iw * s) * ax, y + (h - ih * s) * ay, iw * s, ih * s);
      });
    };
    k.video = k.image;
    /** A phone or browser window; draw inside with (x,y,w,h) of its screen. */
    k.device = (kind, x, y, w, draw, o = {}) => {
      const phone = kind === "phone", h = o.h ?? w * (phone ? 2.05 : 0.62), b = phone ? w * 0.035 : 0, bar = phone ? 0 : w * 0.05;
      k.rect(x - w / 2, y - h / 2, w, h, { r: phone ? w * 0.13 : w * 0.02, fill: o.frame ?? "#0b0b0f", shadow: true, stroke: "rgba(255,255,255,.18)", lw: w * 0.006 });
      const sx = x - w / 2 + b, sy = y - h / 2 + b + bar, sw = w - 2 * b, sh = h - 2 * b - bar;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, phone ? w * 0.1 : [0, 0, w * 0.02, w * 0.02]);
      ctx.clip();
      ctx.fillStyle = o.screen ?? "#fff";
      ctx.fillRect(sx, sy, sw, sh);
      draw(sx, sy, sw, sh);
      ctx.restore();
      if (phone) k.rect(x - w * 0.14, sy + w * 0.03, w * 0.28, w * 0.075, { r: w, fill: "#0b0b0f" });
      else ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => k.circle(x - w / 2 + w * (0.03 + i * 0.027), y - h / 2 + bar / 2, w * 0.008, { fill: c }));
    };

    /* ------------------------------ Data ------------------------------ */
    /** data: [{label, value, color?}] */
    k.bars = (data, x, y, w, h, o = {}) => {
      const top = o.max ?? Math.max(...data.map((d) => d.value)), n = data.length, gap = (w / n) * 0.3, bw = w / n - gap, fs = o.size ?? Math.min(bw * 0.34, h * 0.07);
      const rtl = data.some((d) => RTL.test(d.label ?? ""));
      data.forEach((d, i) => {
        const p = k.p((o.at ?? 0) + i * 0.12, (o.at ?? 0) + i * 0.12 + 0.8, "out");
        const bx = x + gap / 2 + (rtl ? n - 1 - i : i) * (bw + gap), room = h - fs * 3.4, bh = Math.max(1, (d.value / top) * room * p);
        k.rect(bx, y + h - fs * 1.8 - bh, bw, bh, { r: bw * 0.14, fill: d.color ?? o.color ?? "#6366f1" });
        k.text(k.count(d.value, (o.at ?? 0) + i * 0.12, (o.at ?? 0) + i * 0.12 + 0.8, o), { x: bx + bw / 2, y: y + h - fs * 2.7 - bh, size: fs, alpha: p, color: o.text ?? "#fff", maxWidth: bw * 1.35 });
        k.text(d.label ?? "", { x: bx + bw / 2, y: y + h - fs * 0.7, size: fs, weight: 400, color: o.text ?? "#fff", maxWidth: bw * 1.35, maxLines: 1 });
      });
    };
    k.donut = (data, x, y, r, o = {}) => {
      const sum = data.reduce((s, d) => s + d.value, 0) || 1, P = ["#6366f1", "#22c55e", "#f59e0b", "#ec4899", "#0ea5e9", "#a855f7"];
      const p = k.p(o.at ?? 0, (o.at ?? 0) + (o.d ?? 1.1), "inOut");
      let a = -Math.PI / 2;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = o.lw ?? r * 0.32;
      data.forEach((d, i) => {
        const e = a + (d.value / sum) * 2 * Math.PI * p;
        ctx.strokeStyle = d.color ?? P[i % P.length];
        ctx.beginPath();
        ctx.arc(x, y, r - ctx.lineWidth / 2, a, Math.max(a, e - (data.length > 1 ? 0.03 : 0)));
        ctx.stroke();
        a = e;
      });
      ctx.restore();
    };
    /** Paper pieces falling from `at`. */
    k.confetti = (at = 0, o = {}) => {
      const age = k.t - at;
      if (age < 0 || age > 5) return;
      const r = rng(o.seed ?? 3), cs = o.colors ?? ["#f43f5e", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7"];
      for (let i = 0; i < (o.count ?? 120); i++) {
        const a = -Math.PI / 2 + (r() - 0.5) * 2.4, v = (0.5 + r()) * H * 0.75, x = (o.x ?? W / 2) + Math.cos(a) * v * age * 0.8 + Math.sin(age * 3 + i) * k.min * 0.02;
        const y = (o.y ?? H * 0.55) + Math.sin(a) * v * age + 0.5 * H * 0.9 * age * age, s = k.min * (0.008 + r() * 0.012);
        k.rect(x, y, s * 1.6, s * Math.abs(Math.cos(age * (3 + r() * 5))) + 1, { fill: cs[i % cs.length], rotate: age * 200 * (r() - 0.5), center: true, alpha: clamp(5 - age) });
      }
    };

    /* ------------------------------- 3D ------------------------------- */
    const worlds = new Map();
    /** build(THREE, scene, camera) runs once and returns update(t). Drawn over the current picture. */
    k.three = (name, build, o = {}) => {
      const T = self.THREE;
      if (!T) throw new Error("Set three: true in config to use k.three.");
      let w = worlds.get(name);
      if (!w) {
        const c = new OffscreenCanvas(canvas.width, canvas.height);
        const renderer = new T.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true });
        renderer.setSize(canvas.width, canvas.height, false);
        const scene = new T.Scene(), camera = new T.PerspectiveCamera(45, W / H, 0.1, 1000);
        camera.position.set(0, 0, 6);
        w = { c, renderer, scene, camera, update: build(T, scene, camera) };
        worlds.set(name, w);
      }
      w.update?.(k.t);
      w.renderer.render(w.scene, w.camera);
      ctx.save();
      ctx.globalAlpha = alpha * (o.alpha ?? 1);
      ctx.drawImage(w.c, 0, 0, W, H);
      ctx.restore();
    };
    k.reset = () => { shift = 0; alpha = 1; depth = 0; ctx = canvas.getContext("2d"); };
    k.dispose = () => { for (const w of worlds.values()) w.renderer.dispose(); };
    return k;
  };
})();
