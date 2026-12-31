/** Notices when the agent goes round in circles: the same call with the same result, or one tool failing again and again. */
const REMIND = 3;
const STOP = 5;

const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v;
const signature = (name: string, args: unknown) => `${name}:${JSON.stringify(sorted(args))}`;

export class Repeats {
  private calls = new Map<string, { n: number; result: string }>();
  private failing = new Map<string, number>();

  /** A reason not to run it at all, or null. */
  before(name: string, args: unknown): string | null {
    const c = this.calls.get(signature(name, args));
    if (!c || c.n < STOP - 1) return null;
    return `Not run: ${name} was already called ${c.n} times with exactly these arguments, always with the same result. Work with that result, take another way, or tell the user plainly what can't be done.`;
  }

  /** A hint to add to the result, or null. */
  after(name: string, args: unknown, result: string, ok: boolean): string | null {
    const key = signature(name, args);
    const c = this.calls.get(key);
    const n = c && c.result === result ? c.n + 1 : 1;
    this.calls.set(key, { n, result });
    const bad = ok ? 0 : (this.failing.get(name) ?? 0) + 1;
    this.failing.set(name, bad);
    if (n >= REMIND) return `This is the same call with the same result for the ${n}rd time. Look at what the result says and change something, or finish.`.replace("4rd", "4th");
    if (bad >= REMIND) return `${name} has failed ${bad} times in a row. Stop varying it by guess: read the reasons again and change the approach (another tool, a simpler version), or tell the user plainly what didn't work.`;
    return null;
  }
}
