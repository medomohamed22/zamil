/** Places and distances from open maps (OpenStreetMap): no key, and nothing about the user is sent but the point searched. */
import type { Tool } from "@/lib/agent/types";
import { piDb } from "@/lib/server/pi";
import { UA } from "./info";

const SOURCE = { title: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" };

interface Point {
  lat: number;
  lon: number;
  name: string;
}
interface Place extends Point {
  km: number;
  address?: string;
  hours?: string;
  phone?: string;
}

/** Everyday words → OpenStreetMap tags. */
const KINDS: [RegExp, string][] = [
  [/صيدلي|pharmac|drugstore/i, '["amenity"="pharmacy"]'],
  [/مستشف|hospital|طوارئ|emergency/i, '["amenity"="hospital"]'],
  [/سنان|dentist/i, '["amenity"="dentist"]'],
  [/عياد|دكتور|طبيب|clinic|doctor/i, '["amenity"~"^(clinic|doctors)$"]'],
  [/مطعم|مطاعم|اكل|أكل|restaurant|food/i, '["amenity"~"^(restaurant|fast_food)$"]'],
  [/كافيه|قهو|مقه|cafe|coffee/i, '["amenity"="cafe"]'],
  [/atm|صراف|ماكينة فلوس|ماكينه فلوس/i, '["amenity"="atm"]'],
  [/بنك|مصرف|bank/i, '["amenity"="bank"]'],
  [/بنزين|محطة وقود|وقود|gas station|petrol|fuel/i, '["amenity"="fuel"]'],
  [/جامع[ةه](?!\p{L})|كلي[ةه](?!\p{L})|university|college/iu, '["amenity"~"^(university|college)$"]'],
  [/مسجد|جامع|mosque/i, '["amenity"="place_of_worship"]["religion"="muslim"]'],
  [/كنيس|church/i, '["amenity"="place_of_worship"]["religion"="christian"]'],
  [/سوبر ?ماركت|بقال|supermarket|grocer/i, '["shop"~"^(supermarket|convenience|grocery)$"]'],
  [/مخبز|فرن|bakery/i, '["shop"="bakery"]'],
  [/مول|mall/i, '["shop"="mall"]'],
  [/مدرس|school/i, '["amenity"="school"]'],
  [/فندق|hotel/i, '["tourism"~"^(hotel|hostel|guest_house)$"]'],
  [/جيم|gym|fitness/i, '["leisure"="fitness_centre"]'],
  [/جراج|باركينج|موقف|parking/i, '["amenity"="parking"]'],
  [/حديق|park/i, '["leisure"="park"]'],
  [/مترو|metro|subway/i, '["station"="subway"]'],
  [/قطر|قطار|train/i, '["railway"="station"]'],
  [/اتوبيس|أتوبيس|باص|\bbus\b/i, '["highway"="bus_stop"]'],
  [/شرط|قسم|police/i, '["amenity"="police"]'],
  [/بريد|post office/i, '["amenity"="post_office"]'],
];
export const tagFor = (what: string) => KINDS.find(([re]) => re.test(what))?.[1] ?? null;

export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}
const mapLink = (p: { lat: number; lon: number }) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;

async function get<T>(url: string, signal?: AbortSignal, body?: string): Promise<T> {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    body,
    headers: { "User-Agent": UA, Accept: "application/json", ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    signal: AbortSignal.any([AbortSignal.timeout(9_000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) throw new Error(`The map service answered ${res.status}.`);
  return (await res.json()) as T;
}

/** Shared for a few days: maps change slowly and the public services ask for few requests. */
async function remembered<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const k = `geo:${key.toLowerCase().slice(0, 200)}`;
  const hit = await piDb<{ value?: T; age_s?: number } | null>("kv_get", { key: k }).catch(() => null);
  if (hit?.value && (hit.age_s ?? 0) < 3 * 86_400) return hit.value;
  const v = await fn();
  void piDb("kv_put", { key: k, value: v }).catch(() => undefined);
  return v;
}

/** "30.04,31.23" or a place name → a point. */
async function locate(text: string, signal?: AbortSignal): Promise<Point> {
  const c = /(-?\d{1,2}\.\d+)\s*[,،]\s*(-?\d{1,3}\.\d+)/.exec(text);
  if (c) return { lat: Number(c[1]), lon: Number(c[2]), name: "" };
  const q = text.trim();
  if (q.length < 2) throw new Error("Say which area or address.");
  const r = await remembered(`at:${q}`, () =>
    get<{ lat: string; lon: string; display_name: string }[]>(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=ar,en&q=${encodeURIComponent(q)}`, signal),
  );
  if (!r.length) throw new Error(`"${q}" wasn't found on the map. Ask for a nearby landmark or a fuller address (area, city).`);
  return { lat: Number(r[0].lat), lon: Number(r[0].lon), name: r[0].display_name };
}

const MIRRORS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"];

type El = { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };

/** `["amenity"~"^(clinic|doctors)$"]` → amenity:clinic, amenity:doctors */
export const tagList = (tag: string) => {
  const m = /\["(\w+)"[=~]"([^"]+)"\]/.exec(tag);
  return m ? m[2].replace(/[$()^]/g, "").split("|").map((v) => `${m[1]}:${v}`) : [];
};

/** The same map data from another service (no opening hours) when the main one is busy. */
async function photon(tag: string | null, words: string, p: { lat: number; lon: number }, radius: number, signal?: AbortSignal): Promise<El[]> {
  const q = new URLSearchParams({ lat: String(p.lat), lon: String(p.lon), limit: "30" });
  if (tag) {
    q.set("radius", String(radius / 1000));
    for (const x of tagList(tag)) q.append("osm_tag", x);
  } else q.set("q", words);
  type Feature = { geometry: { coordinates: [number, number] }; properties: Record<string, string> };
  const r = await get<{ features?: Feature[] }>(`https://photon.komoot.io/${tag ? "reverse" : "api/"}?${q}`, signal);
  return (r.features ?? [])
    .map(({ geometry: { coordinates: [lon, lat] }, properties: x }) => ({ lat, lon, tags: { name: x.name ?? "", "addr:street": x.street ?? "", "addr:suburb": x.district ?? x.city ?? "" } }))
    .filter((e) => kmBetween(p, e) * 1000 <= radius * 1.2);
}

async function nearby(what: string, at: Point, radius: number, signal?: AbortSignal): Promise<Place[]> {
  const tag = tagFor(what);
  const words = what.replace(/["\\[\](){}.*+?^$|]/g, " ").trim();
  // Rounded to about 100 m, so neighbours share one answer and the exact spot isn't sent.
  const p = { lat: Number(at.lat.toFixed(3)), lon: Number(at.lon.toFixed(3)) };
  const around = `(around:${radius},${p.lat},${p.lon})`;
  const query = `[out:json][timeout:12];nwr${tag ?? `["name"~"${words}",i]`}${around};out center tags 60;`;
  const found = await remembered(`near:${tag ?? words}:${p.lat},${p.lon}:${radius}`, async () => {
    for (const url of MIRRORS) {
      try {
        return (await get<{ elements: El[] }>(url, signal, `data=${encodeURIComponent(query)}`)).elements;
      } catch {
        // Often busy: the next one.
      }
    }
    return photon(tag, words, p, radius, signal);
  });
  return found
    .flatMap((e): Place[] => {
      const lat = e.lat ?? e.center?.lat;
      const lon = e.lon ?? e.center?.lon;
      if (lat === undefined || lon === undefined) return [];
      const g = e.tags ?? {};
      const name = g["name:ar"] || g.name || g["name:en"] || g.brand || "";
      return [{ lat, lon, name, km: kmBetween(at, { lat, lon }), address: [g["addr:street"], g["addr:housenumber"], g["addr:suburb"] ?? g["addr:city"]].filter(Boolean).join(" ") || undefined, hours: g.opening_hours, phone: g.phone ?? g["contact:phone"] }];
    })
    .sort((a, b) => a.km - b.km);
}

export const placesTool: Tool = {
  name: "places",
  description:
    "Find places near a point, or the distance and travel time between two points, from open maps. " +
    "near / from / to: coordinates (the user may have shared 📍 their location) or an area/address with its city. If you don't know where the user is, ask for the area, or tell them they can share their location from the + menu. " +
    "Opening hours are often missing: say so instead of guessing. Link each place as [map](its map link) in the user's language, never as a number.",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["nearby", "distance", "find"], description: "nearby: what + near. distance: from + to. find: one place or address by name (what)." },
      what: { type: "string", description: "e.g. صيدلية, ATM, مطعم كشري" },
      near: { type: "string" },
      radius_m: { type: "integer", minimum: 200, maximum: 15000, description: "Default 2000." },
      from: { type: "string" },
      to: { type: "string" },
      walking: { type: "boolean" },
    },
    required: ["action"],
    additionalProperties: false,
  },
  maxCallsPerTurn: 4,
  maxResultChars: 6_000,
  preview: (a) => String(a.what ?? (a.to ? `${a.from ?? ""} → ${a.to}` : "")),
  async run(a, ctx) {
    if (a.action === "distance") {
      const [x, y] = [await locate(String(a.from ?? ""), ctx.signal), await locate(String(a.to ?? ""), ctx.signal)];
      const straight = kmBetween(x, y);
      const path = `${x.lon},${x.lat};${y.lon},${y.lat}?overview=false`;
      const road = await get<{ routes?: { distance: number; duration: number }[] }>(
        a.walking ? `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${path}` : `https://routing.openstreetmap.de/routed-car/route/v1/driving/${path}`,
        ctx.signal,
      ).catch(() => null);
      const r = road?.routes?.[0];
      return {
        text: JSON.stringify({
          from: x.name || String(a.from),
          to: y.name || String(a.to),
          straight_line_km: Number(straight.toFixed(1)),
          ...(r ? { by_road_km: Number((r.distance / 1000).toFixed(1)), minutes_without_traffic: Math.round(r.duration / 60), mode: a.walking ? "walking" : "driving" } : { note: "No road route available; only the straight line is known." }),
          directions: `https://www.google.com/maps/dir/?api=1&origin=${x.lat},${x.lon}&destination=${y.lat},${y.lon}${a.walking ? "&travelmode=walking" : ""}`,
        }),
        sources: [SOURCE],
      };
    }
    const what = String(a.what ?? "").trim();
    if (!what) throw new Error("Say what to look for.");
    if (a.action === "find") {
      const p = await locate(what, ctx.signal);
      return { text: JSON.stringify({ name: p.name, lat: p.lat, lon: p.lon, map: mapLink(p) }), sources: [SOURCE] };
    }
    const at = await locate(String(a.near ?? ""), ctx.signal);
    let radius = typeof a.radius_m === "number" ? a.radius_m : 2_000;
    let list = await nearby(what, at, radius, ctx.signal);
    if (!list.length && radius < 6_000) list = await nearby(what, at, (radius = 6_000), ctx.signal);
    if (!list.length) return { text: `Nothing listed for "${what}" within ${radius / 1000} km. The open map may not have it: suggest searching Google Maps: https://www.google.com/maps/search/${encodeURIComponent(what)}/@${at.lat},${at.lon},15z`, sources: [SOURCE] };
    return {
      text: JSON.stringify({
        near: at.name || String(a.near),
        within_km: radius / 1000,
        // Named places first: an unnamed point is of little use.
        places: [...list.filter((p) => p.name), ...list.filter((p) => !p.name)].slice(0, 10).map((p) => ({ name: p.name || "(no name on the map)", km: Number(p.km.toFixed(2)), address: p.address, hours: p.hours, phone: p.phone, map: mapLink(p) })),
      }),
      sources: [SOURCE],
    };
  },
};
