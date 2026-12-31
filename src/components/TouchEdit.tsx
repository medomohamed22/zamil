"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ProducedImage } from "@/lib/agent/types";
import { Studio, STUDIO_URL } from "@/lib/client/studio";
import type { UILang } from "@/lib/i18n";
import { Icon } from "./icons";

const S = {
  en: {
    reading: "Reading the photo…", first: "The first time takes a little longer.", hint: "Touch anything in the photo to select it, then drag it or choose below.", failed: "This device couldn't read the photo. Use \"Mark area\" instead.",
    remove: "Remove", copy: "Copy", wider: "Whole / part", add: "Add to it", less: "Take from it", behind: "Put behind…", behindHint: "Now touch what should stand in front of it.", color: "Colour", undo: "Undo", bg: "Background", none: "Keep", clear: "None", white: "White", blur: "Soft",
    apply: "Apply", working: "Working on the original photo…", err: { busy: "The workshop is busy or being prepared. Try again in a minute.", rate_limited: "Many edits this hour. Try again later.", not_possible: "That couldn't be done cleanly. Select a little more exactly, or move it less.", failed: "That didn't work. Try again." },
    smaller: "Smaller", larger: "Larger", addHint: "Touch the part that is missing.", lessHint: "Touch the part that is too much.",
  },
  ar: {
    reading: "يقرأ الصورة…", first: "المرة الأولى تأخذ وقتًا أطول قليلًا.", hint: "المس أي شيء في الصورة لتحديده، ثم اسحبه أو اختر من الأسفل.", failed: "لم يستطع هذا الجهاز قراءة الصورة. استخدم «تحديد منطقة».",
    remove: "احذف", copy: "كرّر", wider: "الكل / جزء", add: "أضف إليه", less: "انقص منه", behind: "ضعه خلف…", behindHint: "المس الآن الشيء الذي يجب أن يكون أمامه.", color: "اللون", undo: "تراجع", bg: "الخلفية", none: "كما هي", clear: "شفافة", white: "بيضاء", blur: "مموّهة",
    apply: "تطبيق", working: "يعمل على الصورة الأصلية…", err: { busy: "الورشة مشغولة أو قيد التجهيز. حاول بعد دقيقة.", rate_limited: "تعديلات كثيرة في هذه الساعة. حاول لاحقًا.", not_possible: "لم يمكن تنفيذها بنظافة. حدّد الشيء بدقة أكثر أو حرّكه أقل.", failed: "لم تنجح. حاول مرة أخرى." },
    smaller: "أصغر", larger: "أكبر", addHint: "المس الجزء الناقص.", lessHint: "المس الجزء الزائد.",
  },
} as const;

type Point = [number, number, 0 | 1];
interface Thing {
  id: number;
  points: Point[];
  /** Part, middle, whole. */
  masks: { data: Uint8Array; share: number; score: number }[];
  pick: number;
  mw: number;
  mh: number;
  dx: number;
  dy: number;
  scale: number;
  removed?: boolean;
  copied?: boolean;
  color?: string;
  behind?: number;
}
type Bg = "none" | "clear" | "white" | "blur";
export interface TouchJob {
  objects: Record<string, unknown>[];
  changes: Record<string, unknown>[];
  /** What was done, in words, for the chat. */
  said: string;
}

const COLORS = ["#d62828", "#f77f00", "#fcbf49", "#2a9d5c", "#1d6fb8", "#6d3fc0", "#e75a9b", "#8a5a2b", "#f5f5f5", "#1b1b1b"];
const pct = (v: number) => Math.round(v * 1000) / 10;

function boxOf(t: Thing): [number, number, number, number] {
  const m = t.masks[t.pick].data;
  let [l, tp, r, b] = [t.mw, t.mh, 0, 0];
  for (let y = 0; y < t.mh; y++) for (let x = 0; x < t.mw; x++) if (m[y * t.mw + x] > 127) [l, tp, r, b] = [Math.min(l, x), Math.min(tp, y), Math.max(r, x + 1), Math.max(b, y + 1)];
  return [l / t.mw, tp / t.mh, r / t.mw, b / t.mh];
}

function maskCanvas(t: Thing): HTMLCanvasElement {
  const c = document.createElement("canvas");
  [c.width, c.height] = [t.mw, t.mh];
  const x = c.getContext("2d")!;
  const d = x.createImageData(t.mw, t.mh);
  const m = t.masks[t.pick].data;
  for (let i = 0; i < m.length; i++) d.data[i * 4 + 3] = m[i];
  x.putImageData(d, 0, 0);
  return c;
}

/** The exact job for the server, from what was done on the screen. */
export function jobOf(things: Thing[], bg: Bg, lang: UILang): TouchJob {
  const used = new Set<number>();
  const changes: Record<string, unknown>[] = [];
  const said: string[] = [];
  const ar = lang === "ar";
  const name = (id: number) => `thing${id}`;
  for (const t of things) {
    const moves = Math.abs(t.dx) > 0.004 || Math.abs(t.dy) > 0.004 || Math.abs(t.scale - 1) > 0.02 || t.behind !== undefined;
    if (t.removed) {
      used.add(t.id);
      changes.push({ do: "remove", what: name(t.id) });
      said.push(ar ? "حذف عنصر" : "removed a thing");
      continue;
    }
    if (t.color) {
      used.add(t.id);
      changes.push({ do: "recolor", what: name(t.id), color: t.color });
      said.push(ar ? "تغيير لون" : "changed a colour");
    }
    if (moves || t.copied) {
      used.add(t.id);
      if (t.behind !== undefined) used.add(t.behind);
      changes.push({ do: t.copied ? "copy" : "move", what: name(t.id), right: pct(t.dx), down: pct(t.dy), scale: Math.round(t.scale * 100) / 100, ...(t.behind !== undefined ? { behind: [name(t.behind)] } : {}) });
      said.push(t.copied ? (ar ? "تكرار عنصر" : "copied a thing") : ar ? "تحريك عنصر" : "moved a thing");
    }
  }
  if (bg !== "none") {
    const keep = things.filter((t) => !t.removed);
    keep.forEach((t) => used.add(t.id));
    changes.push(bg === "blur" ? { do: "blur_background", keep: keep.map((t) => name(t.id)), amount: 45 } : { do: "background", keep: keep.map((t) => name(t.id)), color: bg === "white" ? "#ffffff" : "transparent" });
    said.push(ar ? "تغيير الخلفية" : "changed the background");
  }
  const objects = things
    .filter((t) => used.has(t.id))
    .map((t) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [t.mw, t.mh];
      const x = c.getContext("2d")!;
      const d = x.createImageData(t.mw, t.mh);
      t.masks[t.pick].data.forEach((v, i) => d.data.set([v, v, v, 255], i * 4));
      x.putImageData(d, 0, 0);
      return {
        name: name(t.id),
        box: boxOf(t).map(pct),
        points: t.points.filter((p) => p[2]).map((p) => [pct(p[0]), pct(p[1])]),
        not: t.points.filter((p) => !p[2]).map((p) => [pct(p[0]), pct(p[1])]),
        mask: c.toDataURL("image/png"),
      };
    });
  return { objects, changes, said: said.join(ar ? "، " : ", ") };
}

/** Touch a thing in the photo, drag it, remove it, colour it. Finding it happens on this device; the photo itself is changed by the exact tool. */
export function TouchEdit({ img, lang, onCancel, onApply }: { img: ProducedImage; lang: UILang; onCancel: () => void; onApply: (job: TouchJob) => Promise<string | null> }) {
  const s = S[lang];
  const canvas = useRef<HTMLCanvasElement>(null);
  const photo = useRef<ImageBitmap | null>(null);
  const soft = useRef<HTMLCanvasElement | null>(null);
  const studio = useRef<Studio | null>(null);
  const cuts = useRef(new Map<string, HTMLCanvasElement>());
  const [ready, setReady] = useState<"loading" | "ready" | "failed">("loading");
  const [things, setThings] = useState<Thing[]>([]);
  const [now, setNow] = useState<number | null>(null);
  const [mode, setMode] = useState<"pick" | "add" | "less" | "behind">("pick");
  const [panel, setPanel] = useState<"color" | "bg" | null>(null);
  const [bg, setBg] = useState<Bg>("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [past, setPast] = useState<{ things: Thing[]; bg: Bg }[]>([]);
  const drag = useRef<{ id: number; x: number; y: number; dx: number; dy: number; moved: boolean } | null>(null);
  const [size, setSize] = useState({ w: img.width ?? 1000, h: img.height ?? 1000 });

  useEffect(() => {
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("aria-hidden", "true");
    f.title = "Zamil Studio";
    f.style.cssText = "position:fixed;left:-9999px;top:0;width:320px;height:320px;border:0;visibility:hidden";
    f.src = STUDIO_URL;
    const st = new Studio(f);
    studio.current = st;
    document.body.appendChild(f);
    let alive = true;
    void (async () => {
      try {
        const blob = await (await fetch(img.url)).blob();
        const bitmap = await createImageBitmap(blob);
        const k = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
        const view = await createImageBitmap(bitmap, { resizeWidth: Math.round(bitmap.width * k), resizeHeight: Math.round(bitmap.height * k), resizeQuality: "high" });
        if (!alive) return;
        photo.current = view;
        // What a moved thing leaves behind on the screen; the real filling is done on the photo.
        const b = document.createElement("canvas");
        [b.width, b.height] = [Math.max(8, Math.round(view.width / 28)), Math.max(8, Math.round(view.height / 28))];
        b.getContext("2d")!.drawImage(view, 0, 0, b.width, b.height);
        soft.current = b;
        setSize({ w: view.width, h: view.height });
        const r = await st.ask("touchOpen", { blob });
        if (alive) setReady(r.ok ? "ready" : "failed");
      } catch {
        if (alive) setReady("failed");
      }
    })();
    return () => {
      alive = false;
      st.close();
      f.remove();
    };
  }, [img.url]);

  const cutOf = useCallback((t: Thing): HTMLCanvasElement => {
    const key = `${t.id}:${t.pick}:${t.points.length}:${t.color ?? ""}`;
    const known = cuts.current.get(key);
    if (known) return known;
    const c = document.createElement("canvas");
    [c.width, c.height] = [photo.current!.width, photo.current!.height];
    const x = c.getContext("2d")!;
    x.imageSmoothingQuality = "high";
    x.drawImage(maskCanvas(t), 0, 0, c.width, c.height);
    x.globalCompositeOperation = "source-in";
    x.drawImage(photo.current!, 0, 0);
    if (t.color) {
      x.globalCompositeOperation = "source-atop";
      x.globalAlpha = 0.9;
      // Keeps the light and shade, changes the colour.
      const over = document.createElement("canvas");
      [over.width, over.height] = [c.width, c.height];
      const o = over.getContext("2d")!;
      o.drawImage(c, 0, 0);
      o.globalCompositeOperation = "color";
      o.fillStyle = t.color;
      o.fillRect(0, 0, c.width, c.height);
      x.drawImage(over, 0, 0);
      x.globalAlpha = 1;
    }
    cuts.current.set(key, c);
    return c;
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const p = photo.current;
    if (!c || !p) return;
    [c.width, c.height] = [p.width, p.height];
    const x = c.getContext("2d")!;
    x.imageSmoothingQuality = "high";
    if (bg === "none") x.drawImage(p, 0, 0);
    else if (bg === "white") {
      x.fillStyle = "#fff";
      x.fillRect(0, 0, c.width, c.height);
    } else if (bg === "blur") {
      x.filter = "blur(12px)";
      x.drawImage(p, 0, 0);
      x.filter = "none";
    } else for (let i = 0; i * 20 < c.width; i++) for (let j = 0; j * 20 < c.height; j++) {
      x.fillStyle = (i + j) % 2 ? "#ddd" : "#fff";
      x.fillRect(i * 20, j * 20, 20, 20);
    }
    const put = (t: Thing) => {
      const b = boxOf(t);
      const [cx, foot] = [((b[0] + b[2]) / 2) * c.width, b[3] * c.height];
      x.save();
      x.translate(cx + t.dx * c.width, foot + t.dy * c.height);
      x.scale(t.scale, t.scale);
      x.translate(-cx, -foot);
      x.drawImage(cutOf(t), 0, 0);
      x.restore();
    };
    const gone = (t: Thing) => t.removed || (!t.copied && (t.dx !== 0 || t.dy !== 0 || t.scale !== 1));
    if (bg === "none") for (const t of things.filter(gone)) {
      const hole = document.createElement("canvas");
      [hole.width, hole.height] = [c.width, c.height];
      const h = hole.getContext("2d")!;
      h.filter = "blur(3px)";
      h.drawImage(maskCanvas(t), 0, 0, c.width, c.height);
      h.drawImage(maskCanvas(t), 0, 0, c.width, c.height);
      h.filter = "none";
      h.globalCompositeOperation = "source-in";
      h.imageSmoothingQuality = "high";
      h.drawImage(soft.current!, 0, 0, c.width, c.height);
      x.drawImage(hole, 0, 0);
    }
    const here = things.filter((t) => !t.removed);
    // What goes behind something is drawn first.
    for (const t of [...here].sort((a, b) => Number(b.behind !== undefined) - Number(a.behind !== undefined))) if (bg !== "none" || gone(t) || t.color || t.copied || here.some((o) => o.behind === t.id)) put(t);
    const sel = things.find((t) => t.id === now && !t.removed);
    if (sel && !busy) {
      const m = document.createElement("canvas");
      [m.width, m.height] = [c.width, c.height];
      const y = m.getContext("2d")!;
      const b = boxOf(sel);
      const [cx, foot] = [((b[0] + b[2]) / 2) * c.width, b[3] * c.height];
      y.translate(cx + sel.dx * c.width, foot + sel.dy * c.height);
      y.scale(sel.scale, sel.scale);
      y.translate(-cx, -foot);
      const mask = maskCanvas(sel);
      const w = Math.max(3, c.width / 300);
      for (let a = 0; a < 12; a++) y.drawImage(mask, Math.cos(a / 1.91) * w, Math.sin(a / 1.91) * w, c.width, c.height);
      y.globalCompositeOperation = "source-in";
      y.setTransform(1, 0, 0, 1, 0, 0);
      y.fillStyle = "#2f7bff";
      y.fillRect(0, 0, c.width, c.height);
      y.globalCompositeOperation = "destination-out";
      y.translate(cx + sel.dx * c.width, foot + sel.dy * c.height);
      y.scale(sel.scale, sel.scale);
      y.translate(-cx, -foot);
      y.globalAlpha = 0.8;
      y.drawImage(mask, 0, 0, c.width, c.height);
      x.drawImage(m, 0, 0);
    }
  }, [things, now, bg, busy, size, cutOf]);

  const keep = () => setPast((p) => [...p.slice(-40), { things, bg }]);
  const change = (id: number, patch: Partial<Thing>) => {
    keep();
    setThings((l) => l.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  async function find(points: Point[]): Promise<Pick<Thing, "masks" | "pick" | "mw" | "mh"> | null> {
    const r = await studio.current!.ask("touchAt", { points });
    if (!r.ok || !r.made) return null;
    const masks = r.made
      .map((m) => ({ data: m.data, score: Number(m.name.split(" ")[0]), share: Number(m.name.split(" ")[1]) }))
      .filter((m) => m.share > 0.0004)
      .sort((a, b) => a.share - b.share);
    if (!masks.length) return null;
    // The surest answer; "whole / part" goes to the others.
    const best = masks.reduce((a, m, i) => (m.score + (m.share > 0.7 ? -0.3 : 0) > masks[a].score + 0.02 ? i : a), 0);
    return { masks, pick: best, mw: r.width!, mh: r.height! };
  }

  const at = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const hit = (x: number, y: number): Thing | undefined =>
    [...things].reverse().find((t) => {
      if (t.removed) return false;
      const b = boxOf(t);
      const [cx, foot] = [(b[0] + b[2]) / 2, b[3]];
      const [ux, uy] = [(x - cx - t.dx) / t.scale + cx, (y - foot - t.dy) / t.scale + foot];
      const [i, j] = [Math.floor(ux * t.mw), Math.floor(uy * t.mh)];
      return i >= 0 && j >= 0 && i < t.mw && j < t.mh && t.masks[t.pick].data[j * t.mw + i] > 110;
    });

  function down(e: React.PointerEvent) {
    if (ready !== "ready" || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    // A drag may begin anywhere on the selected thing, also in a gap of it; a tap there still selects what is under it.
    const chosen = things.find((o) => o.id === now && !o.removed);
    const near = (o: Thing) => {
      const b = boxOf(o);
      return x > b[0] + o.dx && x < b[2] + o.dx && y > b[1] + o.dy && y < b[3] + o.dy;
    };
    const t = hit(x, y) ?? (chosen && near(chosen) ? chosen : undefined);
    drag.current = { id: mode === "pick" && t ? t.id : -1, x, y, dx: t?.dx ?? 0, dy: t?.dy ?? 0, moved: false };
    if (mode === "pick" && hit(x, y)) setNow(hit(x, y)!.id);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || d.id < 0) return;
    const [x, y] = at(e);
    if (!d.moved && Math.hypot(x - d.x, y - d.y) < 0.012) return;
    if (!d.moved) keep();
    d.moved = true;
    setThings((l) => l.map((t) => (t.id === d.id ? { ...t, dx: d.dx + x - d.x, dy: d.dy + y - d.y } : t)));
  }
  async function up(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || ready !== "ready") return;
    const [x, y] = at(e);
    const sel = things.find((t) => t.id === now);
    if ((mode === "add" || mode === "less") && sel) {
      const points: Point[] = [...sel.points, [x, y, mode === "add" ? 1 : 0]];
      const f = await find(points);
      setMode("pick");
      if (f) change(sel.id, { ...f, points });
      return;
    }
    let t = hit(x, y);
    if (!t) {
      const f = await find([[x, y, 1]]);
      if (!f || things.length >= 8) return;
      t = { id: Math.max(0, ...things.map((o) => o.id)) + 1, points: [[x, y, 1]], ...f, dx: 0, dy: 0, scale: 1 };
      const added = t;
      keep();
      setThings((l) => [...l, added]);
    }
    if (mode === "behind" && sel && t.id !== sel.id) {
      const front = t.id;
      setThings((l) => l.map((o) => (o.id === sel.id ? { ...o, behind: front } : o)));
      setMode("pick");
      return;
    }
    setPanel(null);
    setNow(t.id);
  }

  const job = things.length ? jobSize(things, bg) : 0;
  async function apply() {
    setBusy(true);
    setError("");
    const e = await onApply(jobOf(things, bg, lang));
    if (e) {
      setError(s.err[e as keyof typeof s.err] ?? s.err.failed);
      setBusy(false);
    }
  }
  const sel = things.find((t) => t.id === now && !t.removed);
  const btn = "flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition active:scale-95 disabled:opacity-40";
  const tool = (label: string, onClick: () => void, on = false) => (
    <button key={label} type="button" onClick={onClick} aria-pressed={on} className={`${btn} ${on ? "bg-[#2f7bff] text-white" : "bg-white/12 text-white hover:bg-white/20"}`}>{label}</button>
  );
  return (
    <div className="flex h-full w-full flex-col items-center gap-3 px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-14" onClick={(e) => e.stopPropagation()}>
      <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
        <canvas ref={canvas} data-touch={ready} onPointerDown={down} onPointerMove={move} onPointerUp={(e) => void up(e)} onPointerCancel={() => (drag.current = null)} style={{ aspectRatio: `${size.w} / ${size.h}`, touchAction: "none" }} className="max-h-full max-w-full cursor-crosshair rounded-lg" />
        {(ready !== "ready" || busy) && (
          <div role="status" className="absolute inset-0 flex items-center justify-center">
            <p className="max-w-xs rounded-2xl bg-black/75 px-5 py-3 text-center text-sm font-semibold leading-6 text-white backdrop-blur" dir="auto">
              {ready === "failed" ? s.failed : busy ? s.working : <>{s.reading}<br /><span className="text-xs font-normal opacity-75">{s.first}</span></>}
            </p>
          </div>
        )}
      </div>
      {error && <p role="alert" dir="auto" className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white">{error}</p>}
      <p dir="auto" className="min-h-5 px-2 text-center text-xs text-white/75">{mode === "behind" ? s.behindHint : mode === "add" ? s.addHint : mode === "less" ? s.lessHint : !sel && ready === "ready" ? s.hint : ""}</p>
      {panel === "color" && sel && (
        <div className="flex max-w-full gap-2 overflow-x-auto px-1 py-1">
          {COLORS.map((c) => <button key={c} type="button" aria-label={c} onClick={() => change(sel.id, { color: sel.color === c ? undefined : c })} style={{ background: c }} className={`h-10 w-10 shrink-0 rounded-full border-2 ${sel.color === c ? "border-[#2f7bff]" : "border-white/50"}`} />)}
        </div>
      )}
      {panel === "bg" && (
        <div className="flex max-w-full gap-2 overflow-x-auto">
          {(["none", "clear", "white", "blur"] as const).map((b) => tool(s[b], () => (keep(), setBg(b)), bg === b))}
        </div>
      )}
      {sel && !busy && (
        <div className="flex max-w-full gap-2 overflow-x-auto px-1" dir={lang === "ar" ? "rtl" : "ltr"}>
          {tool(s.remove, () => (change(sel.id, { removed: true }), setNow(null)))}
          {tool(s.behind, () => setMode(mode === "behind" ? "pick" : "behind"), mode === "behind" || sel.behind !== undefined)}
          {tool(s.color, () => setPanel(panel === "color" ? null : "color"), panel === "color")}
          <span className="flex shrink-0 items-center rounded-full bg-white/12 text-white">
            <button type="button" aria-label={s.smaller} onClick={() => change(sel.id, { scale: Math.max(0.3, sel.scale / 1.08) })} className="flex h-11 w-11 items-center justify-center"><Icon name="minus" className="h-4 w-4" /></button>
            <span dir="ltr" className="w-11 text-center text-xs tabular-nums">{Math.round(sel.scale * 100)}%</span>
            <button type="button" aria-label={s.larger} onClick={() => change(sel.id, { scale: Math.min(3, sel.scale * 1.08) })} className="flex h-11 w-11 items-center justify-center"><Icon name="plus" className="h-4 w-4" /></button>
          </span>
          {tool(s.copy, () => change(sel.id, sel.copied ? { copied: undefined, dx: 0 } : { copied: true, dx: sel.dx || 0.12 }), sel.copied === true)}
          {tool(s.bg, () => setPanel(panel === "bg" ? null : "bg"), panel === "bg" || bg !== "none")}
          {sel.masks.length > 1 && tool(s.wider, () => change(sel.id, { pick: (sel.pick + 1) % sel.masks.length }))}
          {tool(s.add, () => setMode(mode === "add" ? "pick" : "add"), mode === "add")}
          {tool(s.less, () => setMode(mode === "less" ? "pick" : "less"), mode === "less")}
        </div>
      )}
      <div className="flex w-full max-w-md gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className={`${btn} flex-1 justify-center bg-white/12 text-white`}><Icon name="close" className="h-4 w-4" /></button>
        <button
          type="button"
          disabled={busy || past.length === 0}
          onClick={() => {
            const last = past.at(-1);
            if (!last) return;
            setPast((p) => p.slice(0, -1));
            setThings(last.things);
            setBg(last.bg);
            setMode("pick");
          }}
          className={`${btn} flex-1 justify-center bg-white/12 text-white`}
        >
          {s.undo}
        </button>
        <button type="button" onClick={() => void apply()} disabled={busy || job === 0} className={`${btn} flex-[2] justify-center bg-white text-black`}>{s.apply}</button>
      </div>
    </div>
  );
}

/** How many changes there are to apply. */
function jobSize(things: Thing[], bg: Bg): number {
  return things.filter((t) => t.removed || t.color || t.copied || t.behind !== undefined || Math.abs(t.dx) > 0.004 || Math.abs(t.dy) > 0.004 || Math.abs(t.scale - 1) > 0.02).length + (bg === "none" ? 0 : 1);
}
