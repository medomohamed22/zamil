/**
 * calculate — exact arithmetic without eval(). Supports + - * / % ^ ( ),
 * decimals, unary minus, and the functions sqrt, abs, round, floor, ceil,
 * min, max, log (base 10), ln, exp, sin, cos, tan, and the constant pi.
 */

import type { Tool } from "@/lib/agent/types";

const FUNCS: Record<string, (...a: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d,
  floor: Math.floor,
  ceil: Math.ceil,
  min: Math.min,
  max: Math.max,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
};

/** Drop thousands separators ("1,250") only outside parentheses, where a
 * comma can never separate function arguments. */
function stripGrouping(src: string): string {
  let depth = 0;
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    if (c === "," && depth === 0 && /\d/.test(src[i - 1] ?? "") && /^\d{3}(?!\d)/.test(src.slice(i + 1))) continue;
    out += c;
  }
  return out;
}

export function evaluate(expr: string): number {
  // Accept Arabic-Indic digits and common symbols.
  const src = stripGrouping(expr)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/×/g, "*")
    .replace(/(\d)\s*[xX]\s*(?=[\d(])/g, "$1*")
    .replace(/÷/g, "/")
    .replace(/٫/g, ".");
  let i = 0;
  const peek = () => src[i];
  const skip = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const fail = (msg: string): never => {
    throw new Error(`${msg} at position ${i + 1}.`);
  };

  const primary = (): number => {
    skip();
    if (peek() === "(") {
      i++;
      const v = expression();
      skip();
      if (peek() !== ")") fail("Missing ')'");
      i++;
      return v;
    }
    if (peek() === "-") {
      i++;
      return -power();
    }
    if (peek() === "+") {
      i++;
      return power();
    }
    const num = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      return Number(num[0]);
    }
    const id = /^[a-z]+/i.exec(src.slice(i));
    if (id) {
      const name = id[0].toLowerCase();
      i += id[0].length;
      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;
      const fn = FUNCS[name];
      if (!fn) fail(`Unknown function "${name}"`);
      skip();
      if (peek() !== "(") fail(`Expected '(' after ${name}`);
      i++;
      const args = [expression()];
      skip();
      while (peek() === ",") {
        i++;
        args.push(expression());
        skip();
      }
      if (peek() !== ")") fail("Missing ')'");
      i++;
      return fn(...args);
    }
    return fail("Unexpected input");
  };
  const power = (): number => {
    const base = primary();
    skip();
    if (peek() === "^") {
      i++;
      return base ** power();
    }
    return base;
  };
  const term = (): number => {
    let v = power();
    for (;;) {
      skip();
      const op = peek();
      if (op !== "*" && op !== "/" && op !== "%") return v;
      i++;
      const r = power();
      if ((op === "/" || op === "%") && r === 0) fail("Division by zero");
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
  };
  function expression(): number {
    let v = term();
    for (;;) {
      skip();
      const op = peek();
      if (op !== "+" && op !== "-") return v;
      i++;
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
  }
  if (src.length > 500) throw new Error("Expression too long.");
  const v = expression();
  skip();
  if (i < src.length) fail("Unexpected input");
  if (!Number.isFinite(v)) throw new Error("The result is not a finite number.");
  return v;
}

export const calculateTool: Tool = {
  name: "calculate",
  description:
    "Evaluate an arithmetic expression exactly (money, percentages, unit math, totals, averages). " +
    "Use it instead of doing non-trivial arithmetic in your head. Example: (1250*12)*1.14 or round(4800/7, 2). " +
    "Write numbers without digit grouping (1250, not 1,250).",
  parameters: {
    type: "object",
    properties: { expression: { type: "string", description: "Expression using numbers, + - * / % ^ ( ) and functions." } },
    required: ["expression"],
    additionalProperties: false,
  },
  preview: (args) => (typeof args.expression === "string" ? args.expression : undefined),
  async run(args) {
    const expr = typeof args.expression === "string" ? args.expression : "";
    const v = evaluate(expr);
    const rounded = Math.abs(v) < 1e15 ? Number(v.toPrecision(15)) : v;
    return { text: `${expr} = ${rounded}` };
  },
};
