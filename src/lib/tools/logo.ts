/** Logos as real vector shapes, in directions to choose from. Server only. */
import { createHash } from "node:crypto";
import type { Tool } from "@/lib/agent/types";
import { extraDb, piDb } from "@/lib/server/pi";
import { brandOf, type Brand } from "./kit";
import { realLogo } from "./realLogo";
import { runInWorkshop, WORK } from "@/lib/server/workshop";
import { answer, bring, fileName, giveMade, HANDED, kindOf, look, NOT_YET, obj, quote, type Shared, start, str } from "./workshop";

const KINDS = ["letter", "arch", "kufi", "seal", "shape", "side", "initial", "stack"];
const MOODS = ["modern", "elegant", "geometric", "friendly", "strong", "kufic"];
const SHAPES = ["circle", "shield", "hexagon", "drop", "arch", "rounded", "diamond"];
const DIR = "logo";

interface Kept {
  job: Record<string, unknown>;
  /** The directions as they stood on the sheet: A, B, C, D. */
  order: string[];
  pick?: string;
  shown?: boolean;
  file: string;
}
const keyOf = (o: Shared) => `lg:${createHash("sha256").update(`${o.uid}:${o.chat}`).digest("hex").slice(0, 40)}`;

export function makeLogoTool(o: Shared): Tool {
  const checked = new Set<string>();
  return {
    name: "make_logo",
    description:
      "Design a logo (لوجو، شعار) in which the name is PART of the mark: the symbol stands for a letter's dot or an O, the name is cut out of a seal or shield, a first-letter app icon, or symbol and name built as one. Clean vector shapes, arabic and latin. Step 1: `name` + `symbols` (+ mood, colors, second, line) → one sheet with up to four directions A-D, each on white, on dark, in one colour and small. Step 2: `pick` the best letter with give: true → the user gets the sheet and that logo as svg, pdf, png and a zip with all versions. Later (\"B\", \"make it green\"): only `pick` or what changes, with give: true. Also for putting a name into a mark the user already has: `picture` = its id.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "The name exactly as the user writes it, in their letters (arabic letters if they ask for arabic or kufic). Only the name: no slogan." },
        second: { type: "string", description: "The same name in the other alphabet, only if it is known or wanted (جلال → Galal)" },
        line: { type: "string", description: "A short line under it that the user gave or that says plainly what they do (2 to 4 words). Leave out rather than invent." },
        symbols: { type: "array", maxItems: 4, items: { type: "string" }, description: "One to three plain English things that fit the business, best first; the first that exists is used: pen-nib, camera, coffee, leaf, scissors, storefront, barbell, book-open, planet, crown, lightning, heart, house, car, tooth, paint-brush, music-note, device-mobile, star-four, mosque, buildings, moon-stars… Architecture or mosques with a LATIN name: symbols mosque, shape arch, ideas shape, seal, letter, initial (the name is cut out of an arch); arch and kufi need the name in arabic letters." },
        picture: { type: "string", description: "Instead of symbols: id of the user's own mark or of a flat one-colour drawing on white (img_…, upload_…). It is traced as one clean shape." },
        mood: { type: "string", enum: MOODS, description: "Letters: modern, elegant (calligraphy, serif), geometric (kufi), friendly (round), strong (heavy), kufic (square kufic, for islamic or egyptian architecture, heritage, mosques; arabic names)" },
        shape: { type: "string", enum: SHAPES, description: "The solid shape for the direction `shape`" },
        colors: { type: "object", properties: { main: { type: "string", description: "#rrggbb, deep enough to read on white" }, accent: { type: "string", description: "#rrggbb, clearly different from main" } } },
        font: { type: "string", description: "Only if the user names one" },
        ideas: { type: "array", maxItems: 4, items: { type: "string", enum: KINDS }, description: "Which directions, only if some are wanted: letter (symbol is part of a letter), arch (arabic: the name itself is the building, its last letter rises and closes over it as a mihrab arch), kufi (arabic: the name in square kufic, built of squares), seal (round), shape (name cut out of a solid shape), side, initial (app icon), stack. Asked for the name INSIDE the mark: letter, seal, shape, initial. Asked that the letters THEMSELVES form the frame, wall or arch, or for kufic: arch and kufi, with the name in arabic letters." },
        pick: { type: "string", description: "A, B, C or D: the direction to finish" },
        file: { type: "string", description: "Name for the files, latin letters" },
        give: { type: "boolean" },
      },
    },
    maxResultChars: 6_000,
    preview: (a) => [str(a.name, 40), str(a.pick, 1) && `→ ${str(a.pick, 1)}`].filter(Boolean).join(" ") || undefined,
    async run(args, ctx) {
      const { box, fresh } = await start(o, ctx);
      const said: string[] = [];
      const last = (await piDb<{ value?: Kept } | null>("kv_get", { key: keyOf(o) }).catch(() => null))?.value ?? null;
      const name = str(args.name, 60);
      const same = last && (!name || name === last.job.name);
      if (!same && !name) throw new Error("There is no logo of yours open here. Start with `name` and `symbols`.");
      // A company of this name exists and has a logo: the user most likely means that one, and it is never imitated.
      if (!same && !checked.has(name.toLowerCase())) {
        checked.add(name.toLowerCase());
        const real = await realLogo(name, ctx.signal).catch(() => null);
        if (real && (await brandOf(o.uid))?.name !== name) {
          return answer([`Not done yet: "${real.name}" exists already (${real.about || "known company"}) and has an official logo. If the user means that company, use find_logo: it gives the real file, in the colour they asked for. Only if the user has said it is their OWN new business of that name, call make_logo again in the same way.`], null, [], null);
        }
      }
      const some: Record<string, unknown> = {};
      for (const k of ["second", "line", "font"] as const) if (typeof args[k] === "string") some[k] = str(args[k], 60);
      if (MOODS.includes(String(args.mood))) some.mood = args.mood;
      if (SHAPES.includes(String(args.shape))) some.shape = args.shape;
      if (args.colors) some.colors = { ...(same ? obj(last.job.colors) : {}), ...obj(args.colors) };
      const base = same ? { ...last.job } : { name };
      // A drawn symbol and a traced mark take each other's place.
      if (Array.isArray(args.symbols) && args.symbols.length) {
        some.symbols = args.symbols.slice(0, 4).map((x) => str(x, 40));
        delete (base as Record<string, unknown>).picture;
      }
      if (str(args.picture, 400)) {
        some.picture = str(args.picture, 400);
        delete (base as Record<string, unknown>).symbols;
      }
      const job: Record<string, unknown> = { ...base, ...some };
      // Where the letters are the whole mark no symbol is drawn.
      const asked = Array.isArray(args.ideas) ? args.ideas.map(String) : [];
      if (!job.symbols && !job.picture && asked.length && asked.every((k) => k === "arch" || k === "kufi")) job.symbols = ["star-four"];
      if (!job.symbols && !job.picture) throw new Error("Give `symbols`: one to three plain English things that fit this business (or `picture`, their own mark).");
      const wanted = (Array.isArray(args.ideas) ? args.ideas : []).filter((k): k is string => KINDS.includes(String(k)));
      const order = wanted.length ? [...new Set(wanted)] : same ? last.order : [];
      const file = str(args.file, 60) ? fileName(args.file, "logo") : same ? last.file : fileName(str(args.second, 40).replace(/[^\w-]+/g, "-") || (/^[\w -]+$/.test(name) ? name.replace(/ +/g, "-") : "logo"), "logo");
      // A picture travels by id and becomes a file next to the job.
      const drawn = { ...job, ...(order.length ? { ideas: order } : {}) } as Record<string, unknown>;
      if (job.picture) {
        const bytes = await bring(String(job.picture), o, ctx);
        const kind = kindOf(bytes, "");
        if (!/^(png|jpg|webp)$/.test(kind)) throw new Error("The mark must be a picture (png, jpg or webp).");
        await box.writeFiles([{ path: `${WORK}/${DIR}/mark.${kind}`, content: bytes }], { signal: ctx.signal });
        drawn.picture = `mark.${kind}`;
      }
      await box.writeFiles([{ path: `${WORK}/${DIR}/job.json`, content: JSON.stringify(drawn) }], { signal: ctx.signal });

      const changed = Object.keys(some).length > 0;
      const letter = str(args.pick, 10).toUpperCase();
      const chosen = /^[A-D]$/.test(letter) ? letter : same && !wanted.length && (changed || args.give === true) ? last.pick : undefined;
      if (letter && !chosen) throw new Error("pick is one letter from the sheet: A, B, C or D.");

      let kept: Kept = same ? { ...last, job, order, file } : { job, order, file };
      let views: string[] = [];
      // The sheet: for a new logo, for other directions, or when it was never drawn on this machine.
      if (!chosen || !same || wanted.length || (!last.shown && fresh)) {
        const r = await runInWorkshop(box, `cd ${DIR} && logo ideas job.json && cp sheet.png ideas-sheet.png`, ctx.signal);
        said.push(r.out);
        if (r.code !== 0) return answer(["Nothing was made. Read the reason, correct it and call again.", ...said], null, [], "no logo was made yet: the last make_logo call failed. Correct it.");
        const made = (await runInWorkshop(box, `cat ${DIR}/ideas.json`, ctx.signal)).out;
        kept = { ...kept, order: JSON.parse(made) as string[], shown: false, pick: undefined };
        views = await look(box, [`${DIR}/ideas-sheet.png`], [], ctx);
        await piDb("kv_put", { key: keyOf(o), value: kept }).catch(() => undefined);
        if (!chosen) {
          said.push(`${NOT_YET} Look at the sheet like a strict art director: is the name spelled and read rightly, does the symbol fit, which direction is strongest? Then make_logo with \`pick\`: that letter and give: true (the user gets the whole sheet and the finished files of your choice). Something wrong → change symbols, mood, colors or ideas first.`);
          return answer(said, null, views, "the logo sheet is drawn but the user has nothing. Call make_logo with pick: the best letter, and give: true.");
        }
      }
      const at = "ABCD".indexOf(chosen!);
      const kind = kept.order[at];
      if (!kind) throw new Error(`There is no ${chosen} on the sheet: it has ${kept.order.map((_, i) => "ABCD"[i]).join(", ")}.`);
      const sheet = kept.shown ? "" : ` && cp ideas-sheet.png ${quote(`${file}-ideas.png`)} && { echo ${quote(`${file}-ideas.png`)}; cat made.txt; } > m2.txt && mv m2.txt made.txt`;
      const r = await runInWorkshop(box, `cd ${DIR} && : > made.txt && logo make job.json --pick ${kind} --voice ${at} --name ${quote(file)}${sheet}`, ctx.signal);
      said.push(r.out);
      if (r.code !== 0) return answer([...said, "Nothing was saved. Choose another direction or change what is named."], null, views, "no logo files were made: the last make_logo call failed. Correct it.");
      const out = args.give === true ? await giveMade(box, DIR, said, o, ctx) : null;
      // The logo starts or renews this person's brand: every later design can use it without being asked.
      let saved = "";
      if (out) {
        try {
          const [color, dark, black, white] = await Promise.all(["", "-for-dark", "-black", "-white"].map(async (t) => String((await box.readFileToBuffer({ path: `${DIR}/${file}${t}.svg`, cwd: WORK }, { signal: ctx.signal })) ?? "")));
          const was = await extraDb<Brand | null>("brand_brief", { uid: o.uid });
          if (color && (!was || was.name === job.name || was.auto)) {
            const { colors } = JSON.parse(/\{.*\}/.exec(r.out)?.[0] ?? "{}") as { colors?: Brand["colors"] };
            const data: Brand = { ...(was?.name === job.name ? was : {}), name: String(job.name), ...(job.second ? { second: String(job.second) } : {}), ...(job.line ? { line: String(job.line) } : {}), mood: String(job.mood ?? "modern"), colors: colors ?? {}, auto: was && !was.auto ? undefined : true, logo: { color, dark, black, white, has_line: Boolean(job.line) } };
            if ((await extraDb<{ ok: boolean }>("brand_put", { uid: o.uid, data })).ok) saved = " This logo is saved as the user's brand; offer in one short line the full set (business card, letterhead, covers…) with brand_kit, and to see it on a mug or a shop sign with mockup.";
          }
        } catch (e) {
          if (ctx.signal?.aborted) throw e;
        }
      }
      kept = { ...kept, pick: chosen, ...(out ? { shown: true } : {}) };
      await piDb("kv_put", { key: keyOf(o), value: kept }).catch(() => undefined);
      said.push(
        out
          ? `${HANDED} In the reply, in the user's language and short: ${sheet ? "one line for each direction on the sheet (A, B, …) saying its idea; which one you finished and why; " : "what the logo says and why it looks like this (idea, letters, colours); "}that they can answer with a letter, or ask for other colours, letters or another symbol. The zip has the versions for dark backgrounds, black and white. The symbol comes from a free library, so for a registered trademark it should be drawn further.${saved}`
          : `${NOT_YET} Look, then make_logo with only give: true.`,
      );
      return answer(said, out, views.length ? views : await look(box, [`${DIR}/sheet.png`], [], ctx), out ? null : "the logo is finished but the user has nothing. Call make_logo with only give: true.");
    },
  };
}
