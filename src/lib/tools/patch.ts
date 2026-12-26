/**
 * Small exact changes to something made of data (a document's content, a montage recipe), the way a
 * programmer edits code: name the place, give the new value, and everything else stays as it was.
 */
export interface Patch {
  replace?: { find: string; replace: string; all?: boolean }[];
  set?: { path: string; value: unknown }[];
  insert?: { path: string; value: unknown }[];
  remove?: string[];
}

export const PATCH_PROPS = {
  replace: {
    type: "array", maxItems: 60,
    description: "Change words wherever they are written: find must match the current text exactly and be unique (or all: true).",
    items: { type: "object", properties: { find: { type: "string" }, replace: { type: "string" }, all: { type: "boolean" } }, required: ["find", "replace"], additionalProperties: false },
  },
  set: {
    type: "array", maxItems: 60,
    description: 'Give a place a new value, e.g. {"path": "accent_color", "value": "#0a7"}, {"path": "sections[2].table.rows[0][1]", "value": "850"}. Counting starts at 0.',
    items: { type: "object", properties: { path: { type: "string" }, value: {} }, required: ["path", "value"], additionalProperties: false },
  },
  insert: {
    type: "array", maxItems: 40,
    description: 'Put a new item in a list before that position; "[end]" adds it last, e.g. {"path": "sections[end]", "value": {…}}.',
    items: { type: "object", properties: { path: { type: "string" }, value: {} }, required: ["path", "value"], additionalProperties: false },
  },
  remove: { type: "array", maxItems: 40, items: { type: "string" }, description: 'Paths to take out, e.g. "sections[3]".' },
} as const;

type Box = Record<string, unknown> | unknown[];

function parts(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  const rest = path.replace(/([^.[\]]+)|\[(\d+|end)\]|\./g, (_m, key: string | undefined, n: string | undefined) => {
    if (key !== undefined) out.push(key);
    else if (n !== undefined) out.push(n === "end" ? "end" : Number(n));
    return "";
  });
  if (rest || !out.length || out.some((p) => p === "__proto__" || p === "constructor" || p === "prototype")) throw new Error(`"${path}" is not a valid path.`);
  return out;
}

const own = (box: unknown, k: string | number): unknown => {
  if (Array.isArray(box)) return typeof k === "number" ? box[k] : undefined;
  return box && typeof box === "object" && Object.hasOwn(box, k) ? (box as Record<string, unknown>)[k] : undefined;
};

/** The list or object holding the last step of a path. */
function holder(root: Box, path: string): { box: Box; last: string | number } {
  const steps = parts(path);
  const last = steps.pop()!;
  let box: unknown = root;
  for (const s of steps) {
    box = own(box, s);
    if (!box || typeof box !== "object") throw new Error(`There is nothing at "${path}" (stopped at ${JSON.stringify(s)}).`);
  }
  return { box: box as Box, last };
}

/** Returns a changed copy. Throws a sentence the model can act on; nothing is changed halfway. */
export function applyPatch<T extends Record<string, unknown>>(original: T, p: Patch): T {
  const copy = structuredClone(original);
  let did = 0;
  for (const r of p.replace ?? []) {
    if (!r.find) throw new Error("find is empty.");
    const count = (v: unknown): number => (typeof v === "string" ? v.split(r.find).length - 1 : v && typeof v === "object" ? Object.values(v).reduce<number>((n, x) => n + count(x), 0) : 0);
    const n = count(copy);
    if (n === 0) throw new Error(`"${r.find.slice(0, 80)}" is not in the current content. Copy it exactly from there.`);
    if (n > 1 && !r.all) throw new Error(`"${r.find.slice(0, 80)}" appears ${n} times. Give more words around it, or all: true.`);
    const swap = (v: unknown): unknown => {
      if (typeof v === "string") return v.split(r.find).join(r.replace);
      if (Array.isArray(v)) return v.map(swap);
      if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
      return v;
    };
    Object.assign(copy, swap(copy));
    did++;
  }
  for (const s of p.set ?? []) {
    const { box, last } = holder(copy, s.path);
    if (Array.isArray(box)) {
      if (typeof last !== "number" || last >= box.length) throw new Error(`"${s.path}": this list has ${box.length} items (0 to ${box.length - 1}).`);
      box[last] = s.value;
    } else (box as Record<string, unknown>)[String(last)] = s.value;
    did++;
  }
  for (const s of p.insert ?? []) {
    const { box, last } = holder(copy, s.path);
    if (!Array.isArray(box)) throw new Error(`"${s.path}" is not a place in a list.`);
    const at = last === "end" ? box.length : Number(last);
    if (!Number.isInteger(at) || at > box.length) throw new Error(`"${s.path}": this list has ${box.length} items.`);
    box.splice(at, 0, s.value);
    did++;
  }
  // From the end, so the positions named before stay true.
  const gone = (p.remove ?? []).map((path) => ({ path, ...holder(copy, path) })).sort((a, b) => Number(b.last) - Number(a.last) || 0);
  for (const g of gone) {
    if (own(g.box, g.last) === undefined) throw new Error(`There is nothing at "${g.path}".`);
    if (Array.isArray(g.box)) g.box.splice(Number(g.last), 1);
    else delete (g.box as Record<string, unknown>)[String(g.last)];
    did++;
  }
  if (!did) throw new Error("No change was given.");
  return copy;
}
