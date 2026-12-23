/**
 * Live-information tools backed by free, keyless APIs: weather, currency,
 * Wikipedia and news. They answer common questions with real data without
 * spending the single web_search call, and their results are short.
 */

import type { Tool } from "@/lib/agent/types";

export const UA = "ZamilAssistant/1.0 (https://zamil-two.vercel.app; personal assistant)";

async function getJson<T>(url: string, signal?: AbortSignal, timeoutMs = 10_000): Promise<T> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeoutMs);
  signal?.addEventListener("abort", () => c.abort(), { once: true });
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: c.signal });
    if (!res.ok) throw new Error(`The data service answered ${res.status}.`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

/** Tiny per-instance cache (results change slowly). */
const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  if (cache.size > 300) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/* ------------------------------ Weather ------------------------------ */

const WMO: Record<number, [string, string]> = {
  0: ["clear sky", "صحو"], 1: ["mainly clear", "صحو غالبًا"], 2: ["partly cloudy", "غائم جزئيًا"], 3: ["overcast", "غائم"],
  45: ["fog", "ضباب"], 48: ["rime fog", "ضباب متجمد"], 51: ["light drizzle", "رذاذ خفيف"], 53: ["drizzle", "رذاذ"], 55: ["dense drizzle", "رذاذ كثيف"],
  61: ["light rain", "مطر خفيف"], 63: ["rain", "مطر"], 65: ["heavy rain", "مطر غزير"], 71: ["light snow", "ثلج خفيف"], 73: ["snow", "ثلج"],
  75: ["heavy snow", "ثلج كثيف"], 80: ["rain showers", "زخات مطر"], 81: ["heavy showers", "زخات قوية"], 82: ["violent showers", "زخات عنيفة"],
  95: ["thunderstorm", "عاصفة رعدية"], 96: ["thunderstorm with hail", "عاصفة رعدية مع برد"], 99: ["severe thunderstorm", "عاصفة رعدية شديدة"],
};
const wmo = (code: number, ar: boolean) => (WMO[code] ?? ["unknown", "غير معروف"])[ar ? 1 : 0];

export const weatherTool: Tool = {
  name: "weather",
  description:
    "Current weather and a short forecast (up to 7 days) for a city, from Open-Meteo. Use it for any weather, temperature, rain or 'what to wear' question. " +
    'Example: {"city": "القاهرة", "days": 3}.',
  parameters: {
    type: "object",
    properties: {
      city: { type: "string", description: "City name in any language." },
      days: { type: "integer", minimum: 1, maximum: 7, description: "Forecast days (default 3)." },
    },
    required: ["city"],
    additionalProperties: false,
  },
  preview: (a) => str(a.city),
  async run(a, ctx) {
    const city = str(a.city);
    if (!city) throw new Error("city is required.");
    const days = Math.min(7, Math.max(1, Number(a.days) || 3));
    const ar = /[\u0600-\u06FF]/.test(city);
    const geo = await cached(`geo:${city}`, 7 * 86400_000, () =>
      getJson<{ results?: { name: string; country?: string; latitude: number; longitude: number; timezone?: string }[] }>(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=${ar ? "ar" : "en"}`,
        ctx.signal,
      ),
    );
    const place = geo.results?.[0];
    if (!place) throw new Error(`City "${city}" not found. Try the English name or a bigger nearby city.`);
    const w = await cached(`wx:${place.latitude},${place.longitude},${days}`, 15 * 60_000, () =>
      getJson<{
        current: { temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code: number; time: string };
        daily: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; weather_code: number[]; precipitation_probability_max: number[] };
      }>(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
          "&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code" +
          `&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=auto&forecast_days=${days}`,
        ctx.signal,
      ),
    );
    const c = w.current;
    const lines = [
      `${place.name}${place.country ? `, ${place.country}` : ""} — now (${c.time}): ${Math.round(c.temperature_2m)}°C (feels ${Math.round(c.apparent_temperature)}°C), ${wmo(c.weather_code, ar)}, humidity ${c.relative_humidity_2m}%, wind ${Math.round(c.wind_speed_10m)} km/h.`,
      ...w.daily.time.map(
        (d, i) =>
          `${d}: ${Math.round(w.daily.temperature_2m_min[i])}–${Math.round(w.daily.temperature_2m_max[i])}°C, ${wmo(w.daily.weather_code[i], ar)}, rain chance ${w.daily.precipitation_probability_max[i] ?? 0}%`,
      ),
    ];
    return { text: lines.join("\n"), sources: [{ title: "Open-Meteo", url: "https://open-meteo.com" }] };
  },
};

/* ------------------------------ Currency ------------------------------ */

export const currencyTool: Tool = {
  name: "currency_convert",
  description:
    "Convert money between currencies with today's exchange rates (ExchangeRate-API, updated daily; includes EGP, SAR, AED, KWD, USD, EUR…). " +
    "Use it instead of guessing rates. Prices on the street (e.g. parallel markets) can differ — say so when relevant. " +
    'Example: {"amount": 100, "from": "USD", "to": ["EGP", "SAR"]}.',
  parameters: {
    type: "object",
    properties: {
      amount: { type: "number", description: "Amount (default 1)." },
      from: { type: "string", description: "ISO code, e.g. USD." },
      to: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 8, description: "ISO codes." },
    },
    required: ["from", "to"],
    additionalProperties: false,
  },
  preview: (a) => `${a.amount ?? 1} ${str(a.from)} → ${Array.isArray(a.to) ? a.to.join(", ") : ""}`,
  async run(a, ctx) {
    const from = str(a.from).toUpperCase();
    const to = (Array.isArray(a.to) ? a.to : []).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    const amount = typeof a.amount === "number" && Number.isFinite(a.amount) ? a.amount : 1;
    if (!/^[A-Z]{3}$/.test(from)) throw new Error("from must be a 3-letter currency code, e.g. USD.");
    const data = await cached(`fx:${from}`, 3600_000, () =>
      getJson<{ result: string; rates?: Record<string, number>; time_last_update_utc?: string }>(`https://open.er-api.com/v6/latest/${from}`, ctx.signal),
    );
    if (data.result !== "success" || !data.rates) throw new Error(`Unknown currency "${from}".`);
    const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 });
    const lines = to.map((code) => {
      const r = data.rates?.[code];
      return r ? `${fmt(amount)} ${from} = ${fmt(amount * r)} ${code} (1 ${from} = ${fmt(r)} ${code})` : `${code}: unknown currency`;
    });
    return {
      text: `${lines.join("\n")}\nRates updated: ${data.time_last_update_utc ?? "today"}.`,
      sources: [{ title: "Rates by ExchangeRate-API", url: "https://www.exchangerate-api.com" }],
    };
  },
};

/* ------------------------------ Wikipedia ------------------------------ */

export const wikipediaTool: Tool = {
  name: "wikipedia",
  description:
    "Look up a person, place, concept, event or organisation on Wikipedia (Arabic or English) and get a short, reliable summary. " +
    "Prefer it over web_search for encyclopedic facts that do not change often. " +
    'Example: {"query": "نجيب محفوظ", "lang": "ar"}.',
  parameters: {
    type: "object",
    properties: {
      query: { type: "string" },
      lang: { type: "string", enum: ["ar", "en"], description: "Wikipedia language (default: the query's language)." },
    },
    required: ["query"],
    additionalProperties: false,
  },
  preview: (a) => str(a.query),
  async run(a, ctx) {
    const query = str(a.query).slice(0, 200);
    if (!query) throw new Error("query is required.");
    const lang = a.lang === "en" || a.lang === "ar" ? a.lang : /[\u0600-\u06FF]/.test(query) ? "ar" : "en";
    const base = `https://${lang}.wikipedia.org`;
    const search = await cached(`wps:${lang}:${query}`, 86400_000, () =>
      getJson<{ query?: { search?: { title: string }[] } }>(
        `${base}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=1&origin=*`,
        ctx.signal,
      ),
    );
    const title = search.query?.search?.[0]?.title;
    if (!title) throw new Error(`No Wikipedia article found for "${query}". Try other words or the other language.`);
    const page = await cached(`wpp:${lang}:${title}`, 86400_000, () =>
      getJson<{ title: string; description?: string; extract?: string; content_urls?: { desktop?: { page?: string } } }>(
        `${base}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`,
        ctx.signal,
      ),
    );
    const url = page.content_urls?.desktop?.page ?? `${base}/wiki/${encodeURIComponent(title)}`;
    return {
      text: `${page.title}${page.description ? ` — ${page.description}` : ""}\n${page.extract ?? ""}`.trim(),
      sources: [{ title: `Wikipedia: ${page.title}`, url }],
    };
  },
};

/* -------------------------------- News -------------------------------- */

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim();
}

export function parseRss(xml: string, limit = 8): { title: string; url: string; date: string; source: string }[] {
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  return items.slice(0, limit).map((it) => {
    const get = (tag: string) => decodeXml(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(it)?.[1] ?? "");
    return { title: get("title"), url: get("link"), date: get("pubDate"), source: get("source") };
  });
}

export const newsTool: Tool = {
  name: "news",
  description:
    "Latest news headlines on a topic from Google News (titles, sources, dates, links). Use it for 'what's new / latest news about X'; " +
    "it does not use the web_search call. Then summarise the headlines and cite them. " +
    'Example: {"topic": "الذكاء الاصطناعي", "country": "EG"}.',
  parameters: {
    type: "object",
    properties: {
      topic: { type: "string" },
      country: { type: "string", description: "Two-letter country for local editions, e.g. EG, SA, AE, US (default EG for Arabic, US otherwise)." },
    },
    required: ["topic"],
    additionalProperties: false,
  },
  preview: (a) => str(a.topic),
  async run(a, ctx) {
    const topic = str(a.topic).slice(0, 150);
    if (!topic) throw new Error("topic is required.");
    const ar = /[\u0600-\u06FF]/.test(topic);
    const cc = (str(a.country) || (ar ? "EG" : "US")).toUpperCase().slice(0, 2);
    const hl = ar ? "ar" : "en";
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=${hl}&gl=${cc}&ceid=${cc}:${hl}`;
    const xml = await cached(`news:${url}`, 15 * 60_000, async () => {
      const c = new AbortController();
      const t = setTimeout(() => c.abort(), 10_000);
      ctx.signal?.addEventListener("abort", () => c.abort(), { once: true });
      try {
        const res = await fetch(url, { headers: { "User-Agent": UA }, signal: c.signal });
        if (!res.ok) throw new Error(`News service answered ${res.status}.`);
        return await res.text();
      } finally {
        clearTimeout(t);
      }
    });
    const items = parseRss(xml, 8);
    if (!items.length) throw new Error(`No recent news found for "${topic}".`);
    return {
      text: items.map((i, n) => `${n + 1}. ${i.title} — ${i.source} (${i.date})`).join("\n"),
      sources: items.map((i) => ({ title: i.title, url: i.url })),
    };
  },
};


/* ---------------------------- Prayer times ---------------------------- */

/** Calculation method per country (Aladhan ids); others use Aladhan's nearest default. */
const PRAYER_METHOD: Record<string, number> = {
  EG: 5, SA: 4, AE: 16, KW: 9, QA: 10, JO: 23, TR: 13, MA: 21, DZ: 19, TN: 18, SG: 11, FR: 12, RU: 14, US: 2, CA: 2, GB: 15,
};

export const prayerTimesTool: Tool = {
  name: "prayer_times",
  description:
    "Islamic prayer times (Fajr, Sunrise, Dhuhr, Asr, Maghrib, Isha) for a city and date, plus the Hijri date, from Aladhan. " +
    "Uses the official method of the country (e.g. Egyptian General Authority, Umm al-Qura). " +
    'Example: {"city": "الإسكندرية"} or {"city": "Riyadh", "date": "2026-12-25"}.',
  parameters: {
    type: "object",
    properties: {
      city: { type: "string", description: "City name in any language." },
      date: { type: "string", description: "YYYY-MM-DD (default: today in that city)." },
    },
    required: ["city"],
    additionalProperties: false,
  },
  preview: (a) => str(a.city),
  async run(a, ctx) {
    const city = str(a.city);
    if (!city) throw new Error("city is required.");
    const ar = /[\u0600-\u06FF]/.test(city);
    const geo = await cached(`geo:${city}`, 7 * 86400_000, () =>
      getJson<{ results?: { name: string; country?: string; country_code?: string; latitude: number; longitude: number; timezone?: string }[] }>(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=${ar ? "ar" : "en"}`,
        ctx.signal,
      ),
    );
    const place = geo.results?.[0];
    if (!place) throw new Error(`City "${city}" not found. Try the English name or a bigger nearby city.`);
    const raw = str(a.date);
    let day: string;
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const [y, m, d] = raw.split("-");
      day = `${d}-${m}-${y}`;
    } else {
      // Today in the city's own time zone.
      const parts = new Intl.DateTimeFormat("en-GB", { timeZone: place.timezone || "UTC", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
      day = parts.replace(/\//g, "-");
    }
    const method = PRAYER_METHOD[(place.country_code ?? "").toUpperCase()];
    const url =
      `https://api.aladhan.com/v1/timings/${day}?latitude=${place.latitude}&longitude=${place.longitude}` +
      (method !== undefined ? `&method=${method}` : "") +
      (place.timezone ? `&timezonestring=${encodeURIComponent(place.timezone)}` : "");
    const data = await cached(`pray:${url}`, 6 * 3600_000, () =>
      getJson<{
        data: {
          timings: Record<string, string>;
          date: { readable: string; hijri: { day: string; month: { en: string; ar: string }; year: string } };
          meta: { method?: { name?: string } };
        };
      }>(url, ctx.signal),
    );
    const t = data.data.timings;
    const h = data.data.date.hijri;
    const names: [string, string, string][] = [
      ["Fajr", "الفجر", t.Fajr], ["Sunrise", "الشروق", t.Sunrise], ["Dhuhr", "الظهر", t.Dhuhr],
      ["Asr", "العصر", t.Asr], ["Maghrib", "المغرب", t.Maghrib], ["Isha", "العشاء", t.Isha],
    ];
    const lines = [
      `${place.name}${place.country ? `, ${place.country}` : ""} — ${data.data.date.readable} (${h.day} ${ar ? h.month.ar : h.month.en} ${h.year} AH)`,
      ...names.map(([en, arName, time]) => `${ar ? arName : en}: ${(time ?? "").slice(0, 5)}`),
      `Method: ${data.data.meta.method?.name ?? "default"}. Times are local (${place.timezone ?? "local"}).`,
    ];
    return { text: lines.join("\n"), sources: [{ title: "Aladhan prayer times", url: "https://aladhan.com" }] };
  },
};

/** Pi (π) ↔ money at the live PI-USDT price (OKX), then other currencies via today's rates. */
export const piPriceTool: Tool = {
  name: "pi_price",
  description:
    "Live Pi Network coin (π, PI) price and conversions: how much X Pi is in USD/EGP/SAR…, or how many Pi a money amount buys. " +
    "Uses the PI-USDT market price on OKX (USDT ≈ USD) and today's exchange rates. Use it for any Pi price question instead of guessing. " +
    'Examples: {"amount": 100, "from": "PI", "to": ["USD", "EGP"]} · {"amount": 50, "from": "USD", "to": ["PI"]}.',
  parameters: {
    type: "object",
    properties: {
      amount: { type: "number", description: "Amount (default 1)." },
      from: { type: "string", description: "PI, or a 3-letter currency code such as USD." },
      to: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 6, description: "PI and/or currency codes." },
    },
    required: ["from", "to"],
    additionalProperties: false,
  },
  preview: (a) => `${a.amount ?? 1} ${str(a.from)} → ${Array.isArray(a.to) ? a.to.join(", ") : ""}`,
  async run(a, ctx) {
    const from = str(a.from).toUpperCase();
    const to = (Array.isArray(a.to) ? a.to : []).map((x) => String(x).trim().toUpperCase()).filter(Boolean);
    const amount = typeof a.amount === "number" && Number.isFinite(a.amount) && a.amount >= 0 ? a.amount : 1;
    if (from !== "PI" && !/^[A-Z]{3}$/.test(from)) throw new Error('from must be "PI" or a 3-letter currency code.');
    const { piPriceUsd } = await import("@/lib/server/pi");
    const { price } = await piPriceUsd(ctx.signal);
    const fx = await cached("fx:USD", 3600_000, () =>
      getJson<{ result: string; rates?: Record<string, number> }>("https://open.er-api.com/v6/latest/USD", ctx.signal),
    );
    // Everything goes through USD: 1 PI = price USD.
    const usdPer = (code: string): number | null => (code === "PI" ? price : code === "USD" ? 1 : fx.rates?.[code] ? 1 / fx.rates[code] : null);
    const fromUsd = usdPer(from);
    if (fromUsd === null) throw new Error(`Unknown currency "${from}".`);
    const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n < 1 ? 6 : 2 });
    const lines = to.map((code) => {
      const per = usdPer(code);
      return per === null ? `${code}: unknown currency` : `${fmt(amount)} ${from} = ${fmt((amount * fromUsd) / per)} ${code}`;
    });
    return {
      text: `${lines.join("\n")}\n1 PI = ${fmt(price)} USD (OKX PI-USDT, live). Market prices move quickly; other exchanges can differ slightly.`,
    };
  },
};

export const infoTools: Tool[] = [weatherTool, currencyTool, wikipediaTool, newsTool, prayerTimesTool];
