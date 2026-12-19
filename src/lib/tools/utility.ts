/**
 * Small exact utilities that small models often get wrong: dates/time zones
 * (incl. Hijri), unit conversion, plus visual outputs (charts, QR codes) and
 * a side-effect-free "think" scratchpad.
 */

import QRCode from "qrcode";
import { renderChart, type ChartSpec } from "@/lib/image/chart";
import type { Tool } from "@/lib/agent/types";
import { finalizeImageBuffer, newImageId } from "./images";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/* ------------------------------ Date/time ------------------------------ */

function validZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    throw new Error(`Unknown time zone "${tz}". Use IANA names like Africa/Cairo, Asia/Riyadh, Europe/London.`);
  }
}

function describe(d: Date, tz: string): string {
  const greg = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  const arGreg = new Intl.DateTimeFormat("ar-EG", { timeZone: tz, weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(d);
  const hijri = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura", { timeZone: tz, year: "numeric", month: "long", day: "numeric" }).format(d);
  return `${greg} (${tz}) | ${arGreg} | الهجري: ${hijri}`;
}

/** Parse "2026-12-31", "2026-12-31 14:30" (wall time in tz) or ISO with offset. */
function parseInZone(input: string, tz: string): Date {
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(input)) {
    const d = new Date(input);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(input.trim());
  if (!m) throw new Error(`Could not read the date "${input}". Use YYYY-MM-DD or YYYY-MM-DD HH:mm.`);
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
  // Find the offset of tz at that moment and correct for it.
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(asUtc));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));
  return new Date(asUtc - (shown - asUtc));
}

export const datetimeTool: Tool = {
  name: "datetime",
  description:
    "Exact date and time math: current time in a time zone, convert a time between zones, days between two dates, add/subtract days, " +
    "weekday and the Hijri (Umm al-Qura) date. Use it for any 'what time / what date / how many days until' question. " +
    'Examples: {"action":"now","tz":"Africa/Cairo"} · {"action":"diff","date":"2026-12-19","date2":"2027-03-01"} · ' +
    '{"action":"convert","date":"2026-12-20 18:00","tz":"Africa/Cairo","to_tz":"America/New_York"} · {"action":"add","date":"2026-12-19","days":45}.',
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["now", "convert", "diff", "add", "info"] },
      tz: { type: "string", description: "IANA zone (default Africa/Cairo)." },
      to_tz: { type: "string" },
      date: { type: "string", description: "YYYY-MM-DD or YYYY-MM-DD HH:mm (wall time in tz)." },
      date2: { type: "string" },
      days: { type: "number" },
      hours: { type: "number" },
    },
    required: ["action"],
    additionalProperties: false,
  },
  preview: (a) => `${a.action}${a.date ? ` ${a.date}` : ""}`,
  async run(a) {
    const tz = validZone(str(a.tz) || "Africa/Cairo");
    switch (a.action) {
      case "now":
        return { text: `Now: ${describe(new Date(), tz)}` };
      case "convert": {
        const to = validZone(str(a.to_tz) || "UTC");
        const d = parseInZone(str(a.date), tz);
        return { text: `${describe(d, tz)}\n= ${describe(d, to)}` };
      }
      case "diff": {
        const d1 = parseInZone(str(a.date) || new Date().toISOString().slice(0, 10), tz);
        const d2 = parseInZone(str(a.date2), tz);
        const ms = d2.getTime() - d1.getTime();
        const days = ms / 86400_000;
        return { text: `From ${str(a.date) || "today"} to ${str(a.date2)}: ${Math.round(days * 100) / 100} days (${Math.floor(Math.abs(days) / 7)} weeks and ${Math.round(Math.abs(days) % 7)} days; ${Math.round(Math.abs(ms) / 3600_000)} hours).` };
      }
      case "add": {
        const d = parseInZone(str(a.date) || new Date().toISOString().slice(0, 10), tz);
        const out = new Date(d.getTime() + (Number(a.days) || 0) * 86400_000 + (Number(a.hours) || 0) * 3600_000);
        return { text: `Result: ${describe(out, tz)}` };
      }
      default: {
        const d = parseInZone(str(a.date) || new Date().toISOString().slice(0, 10), tz);
        return { text: describe(d, tz) };
      }
    }
  },
};

/* ------------------------------- Units ------------------------------- */

const UNITS: Record<string, Record<string, number>> = {
  length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, nmi: 1852 },
  mass: { mg: 1e-6, g: 0.001, kg: 1, t: 1000, oz: 0.028349523125, lb: 0.45359237 },
  volume: { ml: 0.001, l: 1, m3: 1000, tsp: 0.00492892, tbsp: 0.0147868, cup: 0.24, floz: 0.0295735, gal: 3.78541 },
  area: { m2: 1, km2: 1e6, cm2: 1e-4, ha: 1e4, acre: 4046.8564224, feddan: 4200.83, ft2: 0.09290304, sqmi: 2589988.11 },
  speed: { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, knot: 0.514444 },
  data: { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1048576, gib: 1073741824 },
  time: { s: 1, min: 60, h: 3600, day: 86400, week: 604800 },
};

export function convertUnits(value: number, from: string, to: string): number {
  const f = from.toLowerCase();
  const t = to.toLowerCase();
  const temps = ["c", "f", "k"];
  if (temps.includes(f) && temps.includes(t)) {
    const c = f === "c" ? value : f === "f" ? ((value - 32) * 5) / 9 : value - 273.15;
    return t === "c" ? c : t === "f" ? (c * 9) / 5 + 32 : c + 273.15;
  }
  for (const table of Object.values(UNITS)) {
    if (f in table && t in table) return (value * table[f]) / table[t];
  }
  throw new Error(`Cannot convert ${from} to ${to}. Supported: ${Object.values(UNITS).map((u) => Object.keys(u).join("/")).join("; ")}; c/f/k.`);
}

export const unitsTool: Tool = {
  name: "convert_units",
  description:
    "Exact unit conversion: length, mass, volume (incl. cups/tbsp), area (incl. feddan, acre), speed, data size, time, temperature (c/f/k). " +
    'Example: {"value": 5, "from": "feddan", "to": "m2"}.',
  parameters: {
    type: "object",
    properties: { value: { type: "number" }, from: { type: "string" }, to: { type: "string" } },
    required: ["value", "from", "to"],
    additionalProperties: false,
  },
  preview: (a) => `${a.value} ${a.from} → ${a.to}`,
  async run(a) {
    const v = convertUnits(Number(a.value), str(a.from), str(a.to));
    return { text: `${a.value} ${a.from} = ${Number(v.toPrecision(10))} ${a.to}` };
  },
};

/* ------------------------------- Visuals ------------------------------- */

export const chartTool: Tool = {
  name: "chart",
  description:
    "Draw a chart image (bar, line or pie) from numbers, with Arabic or English labels. Use it whenever numbers are easier to see than read " +
    "(comparisons, trends, shares). " +
    'Example: {"type":"bar","title":"المبيعات 2026","labels":["يناير","فبراير","مارس"],"series":[{"name":"المبيعات","values":[120,150,90]}]}.',
  parameters: {
    type: "object",
    properties: {
      type: { type: "string", enum: ["bar", "line", "pie"] },
      title: { type: "string" },
      labels: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 30 },
      series: {
        type: "array",
        minItems: 1,
        maxItems: 6,
        items: {
          type: "object",
          properties: { name: { type: "string" }, values: { type: "array", items: { type: "number" } } },
          required: ["values"],
          additionalProperties: false,
        },
      },
      colors: { type: "array", items: { type: "string" } },
    },
    required: ["type", "labels", "series"],
    additionalProperties: false,
  },
  preview: (a) => `${a.type}: ${str(a.title)}`,
  async run(a, ctx) {
    const png = await renderChart(a as unknown as ChartSpec);
    const id = newImageId();
    const img = await finalizeImageBuffer(ctx, id, png, `chart: ${str(a.title)}`, { width: 1200, height: 750 });
    return { text: `Chart ${id} is shown to the user. Add one or two lines of insight, do not repeat all the numbers.`, images: [img] };
  },
};

export const qrTool: Tool = {
  name: "qr_code",
  description:
    "Make a QR code image for a link, text, phone number, Wi-Fi login (WIFI:T:WPA;S:<name>;P:<password>;;) or contact card. " +
    'Example: {"content": "https://zamil-two.vercel.app"}.',
  parameters: {
    type: "object",
    properties: {
      content: { type: "string" },
      color: { type: "string", description: "Hex color of the dots (default black)." },
    },
    required: ["content"],
    additionalProperties: false,
  },
  preview: (a) => str(a.content).slice(0, 60),
  async run(a, ctx) {
    const content = str(a.content).slice(0, 1500);
    if (!content) throw new Error("content is required.");
    const dark = /^#[0-9a-f]{6}$/i.test(str(a.color)) ? str(a.color) : "#000000";
    const png = await QRCode.toBuffer(content, { type: "png", width: 900, margin: 2, errorCorrectionLevel: "M", color: { dark, light: "#ffffff" } });
    const id = newImageId();
    const img = await finalizeImageBuffer(ctx, id, png, `QR: ${content.slice(0, 60)}`, { width: 900, height: 900 });
    return { text: `QR code ${id} is shown to the user (encodes: ${content.slice(0, 80)}).`, images: [img] };
  },
};

/* -------------------------------- Think -------------------------------- */

export const thinkTool: Tool = {
  name: "think",
  description:
    "A private scratchpad: write down your reasoning before an important decision. It changes nothing. Use it ONLY when (a) tool results " +
    "conflict or are surprising, (b) before an irreversible or costly action (making a file, a video, sending/drafting for others), or " +
    "(c) a multi-part request needs you to check every requirement is covered. Never for simple questions. " +
    'Example: {"thought": "User wants 3 things: price list, a chart, and a PDF. Search done; prices differ between sources — use the official one and say so."}.',
  parameters: {
    type: "object",
    properties: { thought: { type: "string" } },
    required: ["thought"],
    additionalProperties: false,
  },
  maxCallsPerTurn: 3,
  async run() {
    return { text: "Noted." };
  },
};

export const utilityTools: Tool[] = [datetimeTool, unitsTool, chartTool, qrTool];
