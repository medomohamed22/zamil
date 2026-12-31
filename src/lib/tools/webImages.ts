/** Ready pictures from the web that may really be used: Wikimedia Commons, then Openverse (free licences, with credit). Server only. */
import { randomBytes } from "node:crypto";
import type { Tool, ToolContext } from "@/lib/agent/types";
import { safeFetch } from "@/lib/server/safeUrl";
import { keepPicture } from "@/lib/server/sites";
import { loadImageBuffer } from "./images";
import { UA } from "./info";

export interface Found {
  title: string;
  url: string;
  page: string;
  credit: string;
}

const plain = (v: unknown, max: number) => String(v ?? "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** Drawings, plans and scans are rarely what "a picture of it" means. */
const NOT_PHOTO = /\b(map|plan|logo|icon|diagram|flag|coat of arms|locator|stamp|chart|section|floor)\b/i;

interface CommonsPage {
  index?: number;
  title: string;
  imageinfo?: { thumburl?: string; url: string; width: number; height: number; mime: string; descriptionurl: string; extmetadata?: Record<string, { value?: unknown }> }[];
}

export function fromCommons(data: { query?: { pages?: Record<string, CommonsPage> } }): Found[] {
  return Object.values(data.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
    .flatMap((p) => {
      const i = p.imageinfo?.[0];
      if (!i || !/^image\/(jpeg|png|webp)$/.test(i.mime) || i.width < 700 || i.width / i.height > 3.2 || i.height / i.width > 2.2 || NOT_PHOTO.test(p.title)) return [];
      const m = i.extmetadata ?? {};
      const by = plain(m.Artist?.value, 60) || "unknown author";
      const title = plain(p.title.replace(/^File:/, "").replace(/\.\w{3,4}$/, "").replace(/_/g, " "), 100);
      return [{ title, url: i.thumburl ?? i.url, page: i.descriptionurl, credit: `${by}, ${plain(m.LicenseShortName?.value, 30) || "free licence"}, Wikimedia Commons` }];
    });
}

async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  return (await res.json()) as T;
}

const INFO = "prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=1280";
const failed = (where: string, e: unknown) => console.error(JSON.stringify({ event: "find_images_failed", where, error: e instanceof Error ? e.message.slice(0, 160) : "" }));

/** Wikimedia only serves programs that say who they are; other sites are fetched like any page. */
async function photo(url: string, signal?: AbortSignal): Promise<{ bytes: Buffer; mime: string } | null> {
  try {
    if (new URL(url).hostname === "upload.wikimedia.org") {
      const limit = AbortSignal.timeout(15_000);
      const res = await fetch(url, { headers: { "User-Agent": UA }, redirect: "error", signal: signal ? AbortSignal.any([signal, limit]) : limit });
      if (!res.ok) throw new Error(`wikimedia answered ${res.status}`);
      const mime = /^image\/(jpeg|png|webp)/.exec(res.headers.get("content-type") ?? "")?.[0];
      const bytes = Buffer.from(await res.arrayBuffer());
      return mime && bytes.length < 12_000_000 ? { bytes, mime } : null;
    }
    const r = await safeFetch(url, { maxBytes: 9_000_000, timeoutMs: 15_000, signal });
    const mime = /^image\/(jpeg|png|webp)/.exec(r.contentType)?.[0];
    return mime ? { bytes: Buffer.from(r.bytes), mime } : null;
  } catch (e) {
    failed("photo", e);
    return null;
  }
}

async function search(query: string, signal?: AbortSignal, short = false): Promise<Found[]> {
  const q = encodeURIComponent(`${query} filetype:bitmap`);
  // The picture an encyclopedia article opens with is nearly always the right one: it comes first.
  const lead = await json<{ query?: { pages?: Record<string, { pageimage?: string }> } }>(
    `https://${/[\u0600-\u06ff]/.test(query) ? "ar" : "en"}.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=1&gsrsearch=${encodeURIComponent(query)}&prop=pageimages&piprop=name`,
    signal,
  )
    .then((d) => Object.values(d.query?.pages ?? {})[0]?.pageimage)
    .then((name) => (name ? json<{ query?: { pages?: Record<string, CommonsPage> } }>(`https://commons.wikimedia.org/w/api.php?action=query&format=json&titles=${encodeURIComponent(`File:${name}`)}&${INFO}`, signal).then(fromCommons) : []))
    .catch((e: unknown) => (failed("wikipedia", e), []));
  const commons = await json<{ query?: { pages?: Record<string, CommonsPage> } }>(
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=14&gsrsearch=${q}&${INFO}`,
    signal,
  ).then(fromCommons, (e: unknown) => (failed("commons", e), []));
  let first = [...lead, ...commons.filter((c) => c.page !== lead[0]?.page)];
  // Every word must match there: a long search that finds nothing is asked again with its last two words, which name the place.
  const words = query.split(/\s+/);
  if (first.length < 2 && words.length > 2 && !short) first = [...first, ...(await search(words.slice(-2).join(" "), signal, true))].filter((f, i, all) => all.findIndex((x) => x.page === f.page) === i);
  if (first.length >= 2) return first;
  const more = await json<{ results?: { title?: string; url?: string; foreign_landing_url?: string; creator?: string; license?: string; license_version?: string; source?: string; width?: number }[] }>(
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=8&license_type=commercial,modification&category=photograph`,
    signal,
  ).then(
    (d) =>
      (d.results ?? []).flatMap((r) =>
        r.url?.startsWith("https://") && (r.width ?? 800) >= 600
          ? [{ title: plain(r.title, 100), url: r.url, page: r.foreign_landing_url ?? r.url, credit: `${plain(r.creator, 60) || "unknown author"}, CC ${String(r.license ?? "").toUpperCase()} ${r.license_version ?? ""}, ${plain(r.source, 30)}` }]
          : [],
      ),
    (e: unknown) => (failed("openverse", e), []),
  );
  return [...first, ...more];
}

/** One row for each search, so the model sees what each picture really shows. */
async function rows(all: { bytes: Buffer }[][]): Promise<string | null> {
  const sharp = (await import("sharp")).default;
  const H = 230;
  const layers: { input: Buffer; left: number; top: number }[] = [];
  let W = 0;
  for (const [y, row] of all.entries()) {
    let x = 0;
    for (const p of row) {
      const input = await sharp(p.bytes).resize({ height: H, width: 420, fit: "inside" }).flatten({ background: "#fff" }).jpeg({ quality: 80 }).toBuffer({ resolveWithObject: true });
      layers.push({ input: input.data, left: x, top: y * (H + 14) });
      x += input.info.width + 14;
    }
    W = Math.max(W, x);
  }
  if (!layers.length) return null;
  const out = await sharp({ create: { width: W, height: all.length * (H + 14), channels: 3, background: "#777" } }).composite(layers).jpeg({ quality: 82 }).toBuffer();
  return `data:image/jpeg;base64,${out.toString("base64")}`;
}

export const findImagesTool: Tool = {
  name: "find_images",
  description:
    "Find real, ready photos on the web (Wikimedia Commons and Openverse: free to use with credit) and bring them in. Use it whenever the user wants pictures \"from the net\" (من النت، صور حقيقية، جاهزة), or a file or presentation about real places, monuments, people, history, animals, art. They come back with ids: put them straight into create_pptx, create_docx, create_pdf or edit_made_file as image_id, or into a design. Never say pictures can't be brought from the internet, and never offer generated ones instead of real ones. To show pictures in the chat: a second call with `give`: the ids.",
  parameters: {
    type: "object",
    properties: {
      searches: {
        type: "array",
        maxItems: 8,
        description: "One for each picture needed, all in ONE call. Short and exact, in English (or the original name): \"Mosque of Ibn Tulun courtyard\", \"Pyramid of Unas Saqqara\", \"Sahure temple Abusir\".",
        items: { type: "string" },
      },
      give: { type: "array", maxItems: 6, items: { type: "string" }, description: "Ids (web_…) to show the user in the chat" },
    },
  },
  maxCallsPerTurn: 4,
  maxResultChars: 7_000,
  preview: (a) => (Array.isArray(a.searches) ? a.searches.map(String).join(" · ").slice(0, 120) : undefined),
  async run(args, ctx: ToolContext) {
    const ids = (Array.isArray(args.give) ? args.give : []).filter((x): x is string => typeof x === "string").slice(0, 6);
    if (ids.length) {
      const images = [];
      for (const id of ids) images.push(await keepPicture(await loadImageBuffer(ctx, id), "photo", ctx.signal));
      return { text: `Shown to the user: ${images.map((i) => i.id).join(", ")}. Name the credit of each in the reply.`, images };
    }
    const searches = [...new Set((Array.isArray(args.searches) ? args.searches : []).map((x) => plain(x, 120)).filter(Boolean))].slice(0, 8);
    if (!searches.length) throw new Error("Give `searches`: one short, exact search for each picture.");
    // Two to choose from for each; fewer when many are needed.
    const each = searches.length > 5 ? 2 : 3;
    const taken = new Set<string>();
    const lines: string[] = [];
    const all: { bytes: Buffer }[][] = [];
    const sources: { title: string; url: string }[] = [];
    const bring = async (query: string) => {
      const found = await search(query, ctx.signal);
      const got: (Found & { id: string; bytes: Buffer })[] = [];
      for (const f of found) {
        if (got.length >= each) break;
        if (taken.has(f.page)) continue;
        taken.add(f.page);
        const r = await photo(f.url, ctx.signal);
        if (!r) continue;
        const id = `web_${randomBytes(4).toString("hex")}`;
        const { bytes } = r;
        ctx.imageRefs.set(id, `data:${r.mime};base64,${bytes.toString("base64")}`);
        got.push({ ...f, id, bytes });
      }
      return got;
    };
    const results: Awaited<ReturnType<typeof bring>>[] = [];
    for (let i = 0; i < searches.length; i += 3) results.push(...(await Promise.all(searches.slice(i, i + 3).map((q) => bring(q).catch(() => [])))));
    for (const [i, got] of results.entries()) {
      if (!got.length) {
        lines.push(`"${searches[i]}": nothing free was found. Search once more with other words (the English or original name).`);
        continue;
      }
      all.push(got);
      lines.push(`Row ${all.length}, "${searches[i]}": ${got.map((g) => `${g.id} = "${g.title}" (credit: ${g.credit})`).join(" | ")}`);
      sources.push({ title: got[0].title, url: got[0].page });
    }
    if (!all.length) throw new Error(`No free pictures were found (${searches.join(", ")}). Try other words once; then say so honestly.`);
    const view = await rows(all).catch(() => null);
    return {
      text: `${lines.join("\n")}\nThe picture shows them row by row, left to right. Choose for each row the one that really shows the subject, and use its id as image_id. The licences ask for credit: end the file with a short slide or section of picture credits (مصادر الصور) with subject, author and licence. The ids are good for this reply only.`,
      sources,
      ...(view ? { viewImages: [view] } : {}),
    };
  },
};
