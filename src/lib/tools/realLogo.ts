/** The logo a company, club or product really has: Wikidata knows it, Wikimedia Commons keeps the file. Never drawn from memory. Server only. */
import type { ProducedFile, ProducedImage, Tool } from "@/lib/agent/types";
import { storeMedia } from "@/lib/server/media";
import { keepPicture } from "@/lib/server/sites";
import { UA } from "./info";
import { fileName, type Shared, str } from "./workshop";

export interface RealLogo {
  name: string;
  about: string;
  file: string;
}

interface Claim {
  rank?: string;
  mainsnak?: { datavalue?: { value?: unknown } };
  qualifiers?: Record<string, unknown>;
}
export interface Entity {
  id: string;
  labels?: Record<string, { value: string }>;
  aliases?: Record<string, { value: string }[]>;
  descriptions?: Record<string, { value: string }>;
  claims?: Record<string, Claim[]>;
}

const plain = (v: string) => v.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

async function ask<T>(url: string, signal?: AbortSignal, ms = 8_000): Promise<T> {
  const limit = AbortSignal.timeout(ms);
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: signal ? AbortSignal.any([signal, limit]) : limit });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return (await r.json()) as T;
}

/** The logo in use now: the preferred one, else the last that has no end date. */
export function logoOf(e: Entity): string | null {
  const all = (e.claims?.P154 ?? []).filter((c) => c.rank !== "deprecated" && typeof c.mainsnak?.datavalue?.value === "string");
  const now = all.filter((c) => !c.qualifiers?.P582);
  const best = all.find((c) => c.rank === "preferred") ?? (now.length ? now : all).at(-1);
  return (best?.mainsnak?.datavalue?.value as string | undefined) ?? null;
}

/** Only something that is really called this; the order of the search is by how well known it is. */
export function pickEntity(name: string, order: string[], found: Record<string, Entity>): RealLogo | null {
  const want = plain(name);
  for (const id of order) {
    const e = found[id];
    const file = e && logoOf(e);
    if (!file) continue;
    const names = [...Object.values(e.labels ?? {}).map((l) => l.value), ...Object.values(e.aliases ?? {}).flat().map((l) => l.value)];
    if (!names.some((n) => plain(n) === want)) continue;
    return { name: e.labels?.en?.value ?? names[0], about: e.descriptions?.en?.value ?? "", file };
  }
  return null;
}

export async function realLogo(name: string, signal?: AbortSignal): Promise<RealLogo | null> {
  if (plain(name).length < 2) return null;
  const lang = /[\u0600-\u06ff]/.test(name) ? "ar" : "en";
  const s = await ask<{ search?: { id: string }[] }>(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&limit=12&language=${lang}&uselang=en&search=${encodeURIComponent(name)}`, signal);
  const ids = (s.search ?? []).map((x) => x.id).filter((x) => /^Q\d+$/.test(x));
  if (!ids.length) return null;
  const d = await ask<{ entities?: Record<string, Entity> }>(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels%7Caliases%7Cdescriptions%7Cclaims&languages=en%7Car&ids=${ids.join("%7C")}`, signal);
  return pickEntity(name, ids, d.entities ?? {});
}

interface Info {
  url: string;
  mime: string;
  descriptionurl: string;
}

async function fileInfo(title: string, signal?: AbortSignal): Promise<Info | null> {
  const d = await ask<{ query?: { pages?: Record<string, { imageinfo?: Info[] }> } }>(
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url%7Cmime&titles=${encodeURIComponent(`File:${title}`)}`,
    signal,
  );
  return Object.values(d.query?.pages ?? {})[0]?.imageinfo?.[0] ?? null;
}

/** Not in Wikidata: a vector file on Commons that carries both the name and the word logo. */
async function onCommons(name: string, signal?: AbortSignal): Promise<RealLogo | null> {
  const d = await ask<{ query?: { pages?: Record<string, { index?: number; title: string }> } }>(
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=10&gsrsearch=${encodeURIComponent(`${name} logo filetype:drawing`)}`,
    signal,
  );
  const hit = Object.values(d.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .map((p) => p.title.replace(/^File:/, ""))
    .find((t) => ` ${plain(t.replace(/\.\w+$/, ""))} `.includes(` ${plain(name)} `) && /logo/i.test(t));
  return hit ? { name, about: "", file: hit } : null;
}

/** All ink in one colour; white parts become see-through, so a name cut out of a shape stays readable. */
export async function oneColour(png: Buffer, hex: string): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128 && Math.min(data[i], data[i + 1], data[i + 2]) < 190) ink += 1;
  const cut = ink > 0;
  for (let i = 0; i < data.length; i += 4) {
    const white = cut ? Math.min(1, Math.max(0, (Math.min(data[i], data[i + 1], data[i + 2]) - 190) / 60)) : 0;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = Math.round(data[i + 3] * (1 - white));
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

const far = (d: Buffer, i: number, c: number[]) => Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]);

/** Many logo files stand on a coloured plate. Without it only the mark is left, with clean soft edges; null when there is none to take away. */
export async function withoutPlate(png: Buffer, keepWhite: boolean): Promise<Buffer | null> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const c0 = at(2, 2);
  const bg = [data[c0], data[c0 + 1], data[c0 + 2]];
  const same = (i: number) => data[i + 3] > 250 && far(data, i, bg) < 14;
  if (![at(2, 2), at(w - 3, 2), at(2, h - 3), at(w - 3, h - 3)].every(same)) return null;
  let rim = 0;
  for (let x = 0; x < w; x += 1) rim += Number(same(at(x, 1))) + Number(same(at(x, h - 2)));
  if (rim < w * 1.2) return null;
  // The colours of the mark itself, and how far the nearest of them is from the plate.
  const count = new Map<number, number>();
  let all = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (far(data, i, bg) < 40) continue;
    all += 1;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  if (all < w * h * 0.004) return null;
  const inks = [...count].filter(([, n]) => n > all * 0.06).map(([k]) => [((k >> 8) << 4) + 8, (((k >> 4) & 15) << 4) + 8, ((k & 15) << 4) + 8]);
  if (!inks.length) return null;
  // White letters without their plate would be invisible on paper.
  if (keepWhite && inks.every((c) => Math.min(...c) > 215)) return null;
  const reach = Math.min(...inks.map((c) => Math.hypot(c[0] - bg[0], c[1] - bg[1], c[2] - bg[2]))) * 0.94;
  for (let i = 0; i < data.length; i += 4) {
    const a = Math.min(1, far(data, i, bg) / reach);
    if (a < 0.04) {
      data[i + 3] = 0;
      continue;
    }
    for (let k = 0; k < 3; k++) data[i + k] = Math.max(0, Math.min(255, Math.round((data[i + k] - (1 - a) * bg[k]) / a)));
    data[i + 3] = Math.round(data[i + 3] * a);
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

/** The same change in the vector file, only if it then really looks like the finished picture. */
export async function matchingSvg(svg: string, target: Buffer, plate: boolean, hex: string | null): Promise<string | null> {
  const sharp = (await import("sharp")).default;
  let s = plate ? svg.replace(/<(rect|path)\b[^>]*?(?:\/>|>\s*<\/\1>)/, "") : svg;
  if (hex) {
    s = s
      .replace(/fill="(?!none|url)[^"]*"/g, `fill="${hex}"`)
      .replace(/fill:\s*(?!none|url)[^;"'}]+/g, `fill:${hex}`)
      .replace(/<svg\b(?![^>]*\sfill=)/, `<svg fill="${hex}"`);
  }
  if (s === svg) return svg;
  try {
    const size = { width: 400, height: 200, fit: "fill" as const };
    const [a, b] = await Promise.all([sharp(Buffer.from(s), { density: 300 }), sharp(target)].map((x) => x.resize(size).ensureAlpha().raw().toBuffer()));
    let off = 0;
    for (let i = 0; i < a.length; i += 4) off += Math.abs(a[i + 3] - b[i + 3]) + (a[i + 3] > 200 && b[i + 3] > 200 ? Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) : 0);
    return off / (a.length / 4) < 12 ? s : null;
  } catch {
    return null;
  }
}

export function findLogoTool(o: Shared): Tool {
  return {
    name: "find_logo",
    description:
      'Get the REAL logo of an existing company, brand, club, app or organisation (لوجو شركة سامسونج، شعار الأهلي، realme): the actual vector file from Wikimedia Commons, given as svg and as png with transparent background, in its own colours, black, white or any colour. Always first when the user names a company that exists; a real logo is never redrawn, imitated or generated. Its picture id can then go into other tools: edit_photo to put it on a photo or a product, mockup, make_design (`logo`). A NEW logo for the user\'s own business is make_logo.',
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "The company as it is officially written, English if it has an English name: realme, Samsung, Al Ahly SC" },
        color: { type: "string", description: '"original" (default), "black", "white" or #rrggbb: exactly what the user asked for' },
      },
      required: ["name"],
    },
    maxCallsPerTurn: 4,
    maxResultChars: 2_500,
    preview: (a) => str(a.name, 40),
    async run(args, ctx) {
      const name = str(args.name, 60);
      if (!name) throw new Error("Give the `name` of the company.");
      const hit = (await realLogo(name, ctx.signal)) ?? (await onCommons(name, ctx.signal));
      const info = hit && (await fileInfo(hit.file, ctx.signal));
      if (!hit || !info) throw new Error(`No official logo file of "${name}" was found. Try once with its full official or English name. Then say so honestly and ask the user for the file; don't draw an imitation.`);
      if (new URL(info.url).hostname !== "upload.wikimedia.org") throw new Error("The logo file can't be opened.");
      const limit = AbortSignal.timeout(20_000);
      const res = await fetch(info.url, { headers: { "User-Agent": UA }, redirect: "error", signal: ctx.signal ? AbortSignal.any([ctx.signal, limit]) : limit });
      if (!res.ok) throw new Error(`The logo file didn't open (${res.status}). Try once more.`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (bytes.length > 8_000_000) throw new Error("The logo file is too large.");
      const svg = info.mime === "image/svg+xml";
      const sharp = (await import("sharp")).default;
      const size = await sharp(bytes).metadata();
      const density = svg ? Math.min(2_400, Math.max(72, (72 * 2_000) / Math.max(size.width ?? 500, size.height ?? 500))) : undefined;
      let png: Buffer = await sharp(bytes, density ? { density } : {}).resize({ width: 2_000, height: 2_000, fit: "inside", withoutEnlargement: !svg }).ensureAlpha().png().toBuffer();
      const said = String(args.color ?? "original").toLowerCase();
      const hex = said === "black" ? "#000000" : said === "white" ? "#ffffff" : /^#[0-9a-f]{6}$/.test(said) ? said : null;
      const plate = await withoutPlate(png, !hex);
      if (plate) png = plate;
      if (hex) png = await oneColour(png, hex);
      const drawn = svg ? await matchingSvg(bytes.toString("utf8"), png, Boolean(plate), hex) : null;
      const vector = svg ? (drawn ? Buffer.from(drawn) : bytes) : null;
      png = await sharp(png).trim({ threshold: 1 }).png().toBuffer().catch(() => png);
      const file = fileName(`${name.replace(/[^\w-]+/g, "-") || "company"}-logo${hex ? `-${said.replace("#", "")}` : ""}`, "logo");
      const image: ProducedImage = await keepPicture(png, file, ctx.signal);
      ctx.emit({ type: "image", image });
      const files: ProducedFile[] = [];
      if (vector) {
        const id = `file_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
        const stored = await storeMedia({ id, kind: "file", mime: "image/svg+xml", bytes: vector, originalBytes: vector.length, signal: ctx.signal });
        files.push({ name: `${file}.svg`, mime: "image/svg+xml", base64: "", size: vector.length, id, url: stored.url, expiresAt: stored.expiresAt });
        o.files.set(id, stored.url);
      }
      return {
        text: `This is the real logo of ${hit.name}${hit.about ? ` (${hit.about})` : ""}, file "${hit.file}". The user has it now: png with transparent background${hex ? ` in ${said}` : ""} = ${image.id}${files.length ? `, and ${drawn ? "the same as svg" : "the original svg, unchanged (with its own background and colours: say so)"} (opens in Illustrator; your id ${files[0].id})` : ""}${plate ? "; the coloured background of the official file was taken away" : ""}. If that isn't the company they mean, search again. Reply in one or two lines; the logo belongs to the company, so one short word that public or commercial use needs its permission.`,
        images: [image],
        ...(files.length ? { files } : {}),
        sources: [{ title: hit.file, url: info.descriptionurl }],
        viewImages: [`data:image/jpeg;base64,${(await sharp(png).resize({ width: 900, height: 900, fit: "inside" }).flatten({ background: hex === "#ffffff" ? "#444" : "#fff" }).jpeg({ quality: 85 }).toBuffer()).toString("base64")}`],
      };
    },
  };
}
