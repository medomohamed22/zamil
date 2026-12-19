/**
 * Chart renderer: bar, line and pie charts drawn as SVG shapes (librsvg)
 * with every label rendered by Pango using the bundled fonts, so Arabic
 * labels are shaped correctly on any server.
 */

import sharp, { type OverlayOptions } from "sharp";
import { fontOf, parseColor, renderTextLayer, sizeOf } from "./editor";

export interface ChartSpec {
  type: "bar" | "line" | "pie";
  title?: string;
  labels: string[];
  series: { name: string; values: number[] }[];
  width?: number;
  height?: number;
  colors?: string[];
}

const PALETTE = ["#1F4E79", "#E67E22", "#27AE60", "#8E44AD", "#C0392B", "#16A085", "#F1C40F", "#7F8C8D"];

function fmt(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}K`;
  return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toFixed(1);
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

async function label(text: string, size: number, color: string, maxWidth: number, weight: "regular" | "bold" = "regular") {
  const { file, family } = fontOf("cairo", weight);
  const buf = await renderTextLayer(text, file, family, size, color, Math.max(20, maxWidth), "center", 0);
  return { buf, ...(await sizeOf(buf)) };
}

export async function renderChart(spec: ChartSpec): Promise<Buffer> {
  const W = Math.min(2000, Math.max(400, spec.width ?? 1200));
  const H = Math.min(2000, Math.max(300, spec.height ?? 750));
  const colors = (spec.colors?.length ? spec.colors : PALETTE).map((c) => parseColor(c, "#1F4E79").hex);
  const labels = spec.labels.slice(0, 30);
  const series = spec.series.slice(0, 6).map((s) => ({ name: s.name, values: labels.map((_, i) => Number(s.values[i]) || 0) }));
  if (!labels.length || !series.length) throw new Error("A chart needs labels and at least one series.");

  const overlays: OverlayOptions[] = [];
  const put = async (text: string, cx: number, top: number, size: number, color = "#333333", maxW = 300, weight: "regular" | "bold" = "regular") => {
    if (!text) return 0;
    const l = await label(text, size, color, maxW, weight);
    overlays.push({ input: l.buf, left: Math.max(0, Math.min(W - l.width, Math.round(cx - l.width / 2))), top: Math.max(0, Math.min(H - l.height, Math.round(top))) });
    return l.height;
  };

  let svgBody = "";
  const titleH = spec.title ? await put(spec.title, W / 2, 18, Math.round(H * 0.045), "#111111", W - 80, "bold") + 30 : 20;
  const legendH = series.length > 1 || spec.type === "pie" ? 44 : 0;

  if (spec.type === "pie") {
    const vals = series[0].values.map((v) => Math.max(0, v));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const r = Math.min(W * 0.32, (H - titleH - 40) / 2);
    const cx = W * 0.36;
    const cy = titleH + (H - titleH) / 2;
    let a0 = -Math.PI / 2;
    for (let i = 0; i < vals.length; i++) {
      const a1 = a0 + (vals[i] / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a: number) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
      svgBody += vals.length === 1
        ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${colors[0]}"/>`
        : `<path d="M${cx},${cy} L${p(a0)} A${r},${r} 0 ${large} 1 ${p(a1)} Z" fill="${colors[i % colors.length]}" stroke="#fff" stroke-width="3"/>`;
      const mid = (a0 + a1) / 2;
      if (vals[i] / total > 0.04) await put(`${Math.round((vals[i] / total) * 100)}%`, cx + r * 0.65 * Math.cos(mid), cy + r * 0.65 * Math.sin(mid) - 14, 24, "#ffffff", 120, "bold");
      a0 = a1;
    }
    // Legend on the side.
    let ly = titleH + 30;
    for (let i = 0; i < labels.length; i++) {
      svgBody += `<rect x="${W * 0.7}" y="${ly + 6}" width="22" height="22" rx="4" fill="${colors[i % colors.length]}"/>`;
      overlays.push({ input: (await label(`${labels[i]} (${fmt(vals[i])})`, 22, "#333333", W * 0.26)).buf, left: Math.round(W * 0.7 + 32), top: Math.round(ly) });
      ly += 40;
    }
  } else {
    const left = 90;
    const right = 40;
    const top = titleH + 10;
    const bottom = 70 + legendH;
    const plotW = W - left - right;
    const plotH = H - top - bottom;
    const max = niceMax(Math.max(...series.flatMap((s) => s.values), 0));
    const y = (v: number) => top + plotH - (Math.max(0, v) / max) * plotH;
    for (let g = 0; g <= 4; g++) {
      const v = (max / 4) * g;
      svgBody += `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e5e5" stroke-width="2"/>`;
      await put(fmt(v), left / 2, y(v) - 14, 20, "#777777", left - 10);
    }
    const step = plotW / labels.length;
    if (spec.type === "bar") {
      const groupW = step * 0.72;
      const barW = groupW / series.length;
      series.forEach((s, si) =>
        s.values.forEach((v, i) => {
          const x = left + i * step + (step - groupW) / 2 + si * barW;
          svgBody += `<rect x="${x}" y="${y(v)}" width="${Math.max(2, barW - 4)}" height="${top + plotH - y(v)}" rx="4" fill="${colors[si % colors.length]}"/>`;
        }),
      );
      if (series.length === 1) {
        for (let i = 0; i < labels.length; i++) await put(fmt(series[0].values[i]), left + i * step + step / 2, y(series[0].values[i]) - 30, 20, "#333333", step);
      }
    } else {
      series.forEach((s, si) => {
        const pts = s.values.map((v, i) => `${left + i * step + step / 2},${y(v)}`).join(" ");
        svgBody += `<polyline points="${pts}" fill="none" stroke="${colors[si % colors.length]}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
        s.values.forEach((v, i) => (svgBody += `<circle cx="${left + i * step + step / 2}" cy="${y(v)}" r="7" fill="${colors[si % colors.length]}"/>`));
      });
    }
    svgBody += `<line x1="${left}" x2="${W - right}" y1="${top + plotH}" y2="${top + plotH}" stroke="#999" stroke-width="2"/>`;
    const labelSize = labels.length > 12 ? 16 : 20;
    for (let i = 0; i < labels.length; i++) await put(labels[i], left + i * step + step / 2, top + plotH + 12, labelSize, "#444444", step - 4);
    if (legendH) {
      let lx = left;
      for (let si = 0; si < series.length; si++) {
        svgBody += `<rect x="${lx}" y="${H - legendH + 6}" width="22" height="22" rx="4" fill="${colors[si % colors.length]}"/>`;
        const l = await label(series[si].name, 20, "#333333", 300);
        overlays.push({ input: l.buf, left: Math.round(lx + 30), top: Math.round(H - legendH) });
        lx += 30 + l.width + 30;
      }
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#ffffff"/>${svgBody}</svg>`;
  return sharp(Buffer.from(svg)).composite(overlays).png().toBuffer();
}
