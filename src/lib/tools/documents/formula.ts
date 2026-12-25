/**
 * Works out simple spreadsheet formulas, so a file shows its numbers in previews that don't
 * calculate, and so a formula that points at the wrong cell is caught before the user gets it.
 * Knows + - * / ^ %, brackets, references (also to other sheets), ranges, and common functions.
 */
export type Cell = string | number;
export interface Grid {
  name: string;
  /** Row 1 of the sheet is index 0. */
  rows: Cell[][];
}
class Unsupported extends Error {}
export class FormulaError extends Error {}

const colIndex = (s: string) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const TOKEN = /\s*(?:((?:'[^']+'|[\p{L}\p{N}_]+)!)?(\$?[A-Za-z]{1,2}\$?\d+)(?::(\$?[A-Za-z]{1,2}\$?\d+))?|(\d+(?:\.\d+)?)|"([^"]*)"|([A-Za-z]+)(?=\()|(<>|<=|>=|[-+*/^(),%<>=&;]))/uy;

type Value = number | string;
type Arg = Value | Value[];
interface Tok {
  kind: "ref" | "num" | "str" | "fn" | "op";
  v: string;
  sheet?: string;
  to?: string;
}

function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.trimEnd().length) {
    const m = TOKEN.exec(src);
    if (!m) throw new Unsupported(src);
    if (m[2]) out.push({ kind: "ref", v: m[2], sheet: m[1]?.slice(0, -1).replace(/^'|'$/g, ""), to: m[3] });
    else if (m[4] !== undefined) out.push({ kind: "num", v: m[4] });
    else if (m[5] !== undefined) out.push({ kind: "str", v: m[5] });
    else if (m[6]) out.push({ kind: "fn", v: m[6].toUpperCase() });
    else out.push({ kind: "op", v: m[7] === ";" ? "," : m[7] });
  }
  return out;
}

const num = (v: Value): number => {
  if (typeof v === "number") return v;
  if (v.trim() === "") return 0;
  const n = Number(v.replace(/,/g, ""));
  if (Number.isNaN(n)) throw new FormulaError(`uses the text "${v.slice(0, 30)}" as a number`);
  return n;
};

/** The value of every formula cell, keyed "sheet!row:col" (from 0). A null value = not supported here; Excel works it out. */
export function evaluate(grids: Grid[]): { values: Map<string, Value | null>; problems: string[] } {
  const values = new Map<string, Value | null>();
  const problems: string[] = [];
  const busy = new Set<string>();
  const where = (g: Grid, r: number, c: number) => `${g.name}!${String.fromCharCode(65 + c)}${r + 1}`;

  const cell = (g: Grid, r: number, c: number): Value => {
    const raw = g.rows[r]?.[c] ?? "";
    if (typeof raw !== "string" || !/^=./.test(raw)) return raw;
    const key = `${g.name}!${r}:${c}`;
    if (values.has(key)) {
      const v = values.get(key) as Value | null;
      if (v === null) throw new Unsupported(raw);
      return v;
    }
    if (busy.has(key)) throw new FormulaError("goes round in a circle");
    busy.add(key);
    try {
      const v = parse(raw.slice(1), g);
      values.set(key, v);
      return v;
    } catch (e) {
      values.set(key, null);
      if (e instanceof FormulaError) problems.push(`${where(g, r, c)} (${raw.slice(0, 60)}) ${e.message}`);
      throw new Unsupported(raw);
    } finally {
      busy.delete(key);
    }
  };

  function parse(src: string, home: Grid): Value {
    const t = tokens(src);
    let i = 0;
    const is = (v: string) => t[i]?.kind === "op" && t[i].v === v;
    const take = (v: string) => {
      if (!is(v)) throw new Unsupported(src);
      i++;
    };
    const at = (ref: string) => {
      const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(ref) as RegExpExecArray;
      return [Number(m[2]) - 1, colIndex(m[1])];
    };
    const ref = (k: Tok): Arg => {
      const g = k.sheet ? grids.find((x) => x.name === k.sheet) : home;
      if (!g) throw new FormulaError(`points at a sheet that does not exist: ${k.sheet}`);
      const [r, c] = at(k.v);
      if (!k.to) return cell(g, r, c);
      const [r2, c2] = at(k.to);
      const out: Value[] = [];
      for (let y = r; y <= Math.min(r2, g.rows.length - 1); y++) for (let x = c; x <= c2; x++) out.push(cell(g, y, x));
      return out;
    };
    const one = (a: Arg): Value => {
      if (Array.isArray(a)) throw new Unsupported(src);
      return a;
    };
    const atom = (): Arg => {
      const k = t[i++];
      if (!k) throw new Unsupported(src);
      if (k.kind === "num") return Number(k.v);
      if (k.kind === "str") return k.v;
      if (k.kind === "ref") return ref(k);
      if (k.kind === "fn") {
        take("(");
        const args: Arg[] = [];
        while (!is(")")) {
          args.push(compare());
          if (!is(")")) take(",");
        }
        take(")");
        return call(k.v, args);
      }
      if (k.v === "(") {
        const v = compare();
        take(")");
        return v;
      }
      if (k.v === "-") return -num(one(percent()));
      if (k.v === "+") return one(percent());
      throw new Unsupported(src);
    };
    const percent = (): Arg => {
      let v = atom();
      while (is("%")) {
        i++;
        v = num(one(v)) / 100;
      }
      return v;
    };
    const power = (): Arg => {
      const v = percent();
      if (!is("^")) return v;
      i++;
      return num(one(v)) ** num(one(power()));
    };
    const product = (): Arg => {
      let v = power();
      while (is("*") || is("/")) {
        const op = t[i++].v;
        const b = num(one(power()));
        if (op === "/" && b === 0) throw new FormulaError("divides by zero or an empty cell");
        v = op === "*" ? num(one(v)) * b : num(one(v)) / b;
      }
      return v;
    };
    const sum = (): Arg => {
      let v = product();
      while (is("+") || is("-")) {
        const op = t[i++].v;
        const b = num(one(product()));
        v = op === "+" ? num(one(v)) + b : num(one(v)) - b;
      }
      while (is("&")) {
        i++;
        v = `${one(v)}${one(product())}`;
      }
      return v;
    };
    const compare = (): Arg => {
      const a = sum();
      const op = t[i]?.kind === "op" && /^(<>|<=|>=|<|>|=)$/.test(t[i].v) ? t[i++].v : "";
      if (!op) return a;
      const [x, y] = [one(a), one(sum())];
      const both = typeof x === "number" || typeof y === "number" ? [num(x), num(y)] : [x, y];
      const [p, q] = both;
      return Number(op === "=" ? p === q : op === "<>" ? p !== q : op === "<" ? p < q : op === ">" ? p > q : op === "<=" ? p <= q : p >= q);
    };
    const call = (name: string, args: Arg[]): Value => {
      if (name === "IF") return num(one(args[0])) ? one(args[1]) : one(args[2] ?? 0);
      if (name === "COUNTA") return args.flat().filter((v) => v !== "").length;
      // In a range, Excel skips text and empty cells.
      const nums = args.flatMap((a) => (Array.isArray(a) ? a.filter((v): v is number => typeof v === "number") : [num(a)]));
      if (name === "SUM") return nums.reduce((p, q) => p + q, 0);
      if (name === "AVERAGE") {
        if (!nums.length) throw new FormulaError("averages cells that hold no numbers");
        return nums.reduce((p, q) => p + q, 0) / nums.length;
      }
      if (name === "MIN") return nums.length ? Math.min(...nums) : 0;
      if (name === "MAX") return nums.length ? Math.max(...nums) : 0;
      if (name === "COUNT") return nums.length;
      if (name === "ABS") return Math.abs(nums[0]);
      if (name === "ROUND") return Math.round(nums[0] * 10 ** (nums[1] ?? 0)) / 10 ** (nums[1] ?? 0);
      throw new Unsupported(name);
    };
    const v = one(compare());
    if (i < t.length) throw new Unsupported(src);
    return typeof v === "number" ? Math.round(v * 1e10) / 1e10 : v;
  }

  for (const g of grids) {
    g.rows.forEach((row, r) =>
      row.forEach((v, c) => {
        if (typeof v !== "string" || !/^=./.test(v)) return;
        try {
          cell(g, r, c);
        } catch {
          // Noted above, or left to Excel.
        }
      }),
    );
  }
  return { values, problems };
}
