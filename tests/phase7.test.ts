import { madeStore } from "@/lib/server/made";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseModel, routeGroups, buildToolGroups, buildTools } from "@/lib/tools";
import { convertUnits, datetimeTool, unitsTool, qrTool, chartTool, thinkTool } from "@/lib/tools/utility";
import { currencyTool, parseRss, weatherTool, wikipediaTool } from "@/lib/tools/info";
import { renderChart } from "@/lib/image/chart";
import { sizeOf } from "@/lib/image/editor";
import type { ToolContext } from "@/lib/agent/types";

const ctx = (): ToolContext => ({ apiKey: "k", baseURL: "", model: "m", thinking: "low", imageRefs: new Map(), made: madeStore(), serverKey: false, clientId: "c", memories: [], emit: () => {} });
afterEach(() => vi.unstubAllGlobals());

describe("router and tool sets", () => {
  it("keeps the core small and routes groups by keywords", () => {
    expect(buildTools({ webSearch: true, memory: false }).length).toBeLessThanOrEqual(9);
    expect(buildToolGroups().map((g) => g.name)).toEqual(["files", "image_editing", "live_info", "extras"]);
    expect(routeGroups("اعملي ملف PDF عن المذاكرة", false)).toContain("files");
    expect(routeGroups("الجو عامل ايه في الإسكندرية بكرة؟", false)).toContain("live_info");
    expect(routeGroups("كم سعر الدولار النهارده", false)).toContain("live_info");
    expect(routeGroups("اعمل رسم بياني للمبيعات", false)).toContain("extras");
    expect(routeGroups("حول 5 فدان الى متر", false)).toContain("extras");
    expect(routeGroups("خلي الخلفية زرقا", true)).toContain("image_editing");
    expect(routeGroups("مرحبا", false)).toEqual([]);
    expect(routeGroups("كام سعر الـ Pi النهارده؟", false)).toContain("live_info");
    expect(routeGroups("100 π كام دولار", false)).toContain("live_info");
  });

  it("escalates only for hard requests or regenerate", () => {
    const base = { requested: "muse-ember-1.1", defaultModel: "muse-ember-1.1", strongModel: "muse-spark-1.3", text: "hi", regenerate: false, thinking: "low", docChars: 0 };
    expect(chooseModel(base)).toEqual({ model: "muse-ember-1.1", escalated: false });
    expect(chooseModel({ ...base, regenerate: true })).toMatchObject({ model: "muse-spark-1.3", reason: "regenerate" });
    expect(chooseModel({ ...base, text: "اعمل دراسة جدوى لمشروع كافيه" })).toMatchObject({ escalated: true, reason: "complex-task" });
    expect(chooseModel({ ...base, docChars: 40_000 })).toMatchObject({ reason: "long-document" });
    expect(chooseModel({ ...base, requested: "muse-wonder-1.0", regenerate: true })).toEqual({ model: "muse-wonder-1.0", escalated: false });
  });
});

describe("utility tools", () => {
  it("converts units exactly", () => {
    expect(convertUnits(1, "feddan", "m2")).toBeCloseTo(4200.83, 1);
    expect(convertUnits(100, "c", "f")).toBeCloseTo(212);
    expect(convertUnits(1, "mi", "km")).toBeCloseTo(1.609344);
    expect(() => convertUnits(1, "kg", "m")).toThrow(/Cannot convert/);
  });

  it("does date math across zones with Hijri", async () => {
    const r = await datetimeTool.run({ action: "diff", date: "2026-12-19", date2: "2027-03-01", tz: "Africa/Cairo" }, ctx());
    expect(r.text).toContain("72 days");
    const c = await datetimeTool.run({ action: "convert", date: "2026-12-20 18:00", tz: "Africa/Cairo", to_tz: "America/New_York" }, ctx());
    expect(c.text).toMatch(/11:00/);
    const n = await datetimeTool.run({ action: "info", date: "2026-12-19" }, ctx());
    expect(n.text).toContain("الهجري");
    await expect(datetimeTool.run({ action: "now", tz: "Mars/Base" }, ctx())).rejects.toThrow(/time zone/);
    expect((await unitsTool.run({ value: 2, from: "km", to: "m" }, ctx())).text).toBe("2 km = 2000 m");
  });

  it("renders charts with Arabic labels and QR codes", async () => {
    for (const type of ["bar", "line", "pie"] as const) {
      const png = await renderChart({ type, title: "المبيعات", labels: ["يناير", "فبراير", "مارس"], series: [{ name: "2026", values: [120, 150, 90] }, { name: "2025", values: [100, 110, 95] }] });
      expect(await sizeOf(png)).toEqual({ width: 1200, height: 750 });
    }
    const q = await qrTool.run({ content: "https://zamil-two.vercel.app" }, ctx());
    expect(q.images?.[0].url).toMatch(/^data:image\/webp;base64,/);
    const c = await chartTool.run({ type: "bar", labels: ["a"], series: [{ values: [1] }] }, ctx());
    expect(c.images).toHaveLength(1);
    expect((await thinkTool.run({ thought: "x" }, ctx())).text).toBe("Noted.");
  });
});

describe("live info tools (mocked APIs)", () => {
  const stub = (map: (url: string) => unknown) =>
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(map(String(url))), { status: 200, headers: { "Content-Type": "application/json" } })));

  it("weather: geocode then forecast, Arabic conditions", async () => {
    stub((u) =>
      u.includes("geocoding")
        ? { results: [{ name: "القاهرة", country: "مصر", latitude: 30, longitude: 31 }] }
        : {
            current: { temperature_2m: 21.4, apparent_temperature: 20, relative_humidity_2m: 50, wind_speed_10m: 12, weather_code: 1, time: "2026-12-19T13:00" },
            daily: { time: ["2026-12-19"], temperature_2m_max: [23], temperature_2m_min: [12], weather_code: [61], precipitation_probability_max: [40] },
          },
    );
    const r = await weatherTool.run({ city: "القاهرة_test", days: 1 }, ctx());
    expect(r.text).toContain("21°C");
    expect(r.text).toContain("صحو غالبًا");
    expect(r.text).toContain("مطر خفيف");
  });

  it("currency: converts with daily rates and flags unknown codes", async () => {
    stub(() => ({ result: "success", rates: { EGP: 50.5, SAR: 3.75 }, time_last_update_utc: "today" }));
    const r = await currencyTool.run({ amount: 100, from: "usd_test".slice(0, 3), to: ["EGP", "XXX"] }, ctx());
    expect(r.text).toContain("100 USD = 5,050 EGP");
    expect(r.text).toContain("XXX: unknown currency");
  });

  it("wikipedia: search then summary with a source link", async () => {
    stub((u) => (u.includes("list=search") ? { query: { search: [{ title: "نجيب محفوظ" }] } } : { title: "نجيب محفوظ", description: "روائي مصري", extract: "حائز على نوبل 1988.", content_urls: { desktop: { page: "https://ar.wikipedia.org/wiki/x" } } }));
    const r = await wikipediaTool.run({ query: "نجيب محفوظ test" }, ctx());
    expect(r.text).toContain("نوبل");
    expect(r.sources?.[0].url).toBe("https://ar.wikipedia.org/wiki/x");
  });

  it("parses Google News RSS", () => {
    const items = parseRss('<rss><channel><item><title><![CDATA[خبر &amp; عاجل]]></title><link>https://n.example/1</link><pubDate>Sat, 19 Dec 2026</pubDate><source url="x">المصدر</source></item></channel></rss>');
    expect(items).toEqual([{ title: "خبر & عاجل", url: "https://n.example/1", date: "Sat, 19 Dec 2026", source: "المصدر" }]);
  });
});
