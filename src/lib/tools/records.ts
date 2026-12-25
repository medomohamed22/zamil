/** The user's own records: anything they want written down over time (expenses, weight, sales, habits…). */
import type { SpaceCard, Tool } from "@/lib/agent/types";
import { toNumber } from "@/lib/numbers";
import { agentDb } from "@/lib/server/pi";

export interface RecordList {
  name: string;
  n: number;
  last: string;
  fields: string[];
}
export interface RecordRow {
  id: number;
  at: string;
  data: Record<string, unknown>;
}

const same = (a: unknown, b: unknown) => {
  const x = toNumber(a);
  const y = toNumber(b);
  if (x !== null && y !== null) return x === y;
  return String(a ?? "").trim().toLowerCase().includes(String(b ?? "").trim().toLowerCase());
};
const round = (n: number) => Math.round(n * 100) / 100;

export interface RecordQuery {
  where?: Record<string, unknown>;
  measure?: string;
  group_by?: string;
}

/** Totals are worked out here, never by the model. */
export function summarize(rows: RecordRow[], q: RecordQuery) {
  const kept = rows.filter((r) => Object.entries(q.where ?? {}).every(([k, v]) => same(r.data[k], v)));
  const stats = (list: RecordRow[]) => {
    if (!q.measure) return { count: list.length };
    const nums = list.map((r) => toNumber(r.data[q.measure as string])).filter((n): n is number => n !== null);
    if (!nums.length) return { count: list.length };
    const sum = nums.reduce((a, b) => a + b, 0);
    return { count: list.length, sum: round(sum), average: round(sum / nums.length), min: Math.min(...nums), max: Math.max(...nums) };
  };
  const keyOf = (r: RecordRow) => (q.group_by === "day" ? r.at : q.group_by === "month" ? r.at.slice(0, 7) : q.group_by === "year" ? r.at.slice(0, 4) : String(r.data[q.group_by as string] ?? "—"));
  let groups: ({ key: string } & ReturnType<typeof stats>)[] | undefined;
  if (q.group_by) {
    const by = new Map<string, RecordRow[]>();
    for (const r of kept) by.set(keyOf(r), [...(by.get(keyOf(r)) ?? []), r]);
    groups = [...by].map(([key, list]) => ({ key, ...stats(list) }));
    groups.sort((a, b) => (/^(day|month|year)$/.test(q.group_by as string) ? a.key.localeCompare(b.key) : ((b as { sum?: number }).sum ?? b.count) - ((a as { sum?: number }).sum ?? a.count)));
  }
  return { kept, all: stats(kept), groups };
}

const day = (v: unknown, today: string): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : today);

function cleanFields(raw: unknown): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries((raw ?? {}) as Record<string, unknown>).slice(0, 12)) {
    if (v === null || v === undefined || v === "" || typeof v === "object") continue;
    out[k.trim().slice(0, 40)] = typeof v === "number" ? v : String(v).slice(0, 300);
  }
  return out;
}

export function recordTools(o: { uid: string; tz: string; max: number; lists: RecordList[] }): Tool[] {
  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: o.tz });
  const card = (list: string, note?: string): SpaceCard => ({ kind: "records", id: list, title: list, ...(note ? { note } : {}) });
  // Tools of one step start together: a total asked beside new entries waits until they are saved.
  let before: Promise<unknown> = Promise.resolve();
  const inOrder = (tool: Tool): Tool => ({
    ...tool,
    run(a, ctx) {
      const now = before.then(() => tool.run(a, ctx));
      before = now.catch(() => undefined);
      return now;
    },
  });
  const db = <T,>(args: Record<string, unknown>) => agentDb<T>("space", { uid: o.uid, ...args });
  const FIELDS = { type: "object", description: 'Column → value, e.g. {"البند": "بنزين", "المبلغ": 150}. Numbers as plain numbers without a unit.', additionalProperties: true };
  const tools: Tool[] = [
    {
      name: "record_add",
      description:
        "Write one or more entries in one of the user's lists (a new name makes a new list). Reuse the list names and column names shown under '# Records' exactly. Several things in one message = several rows. date only when it isn't today. " +
        'Example: {"list": "مصروفات", "rows": [{"fields": {"البند": "بنزين", "المبلغ": 150}}, {"fields": {"البند": "غدا", "المبلغ": 80}}]}.',
      parameters: {
        type: "object",
        properties: {
          list: { type: "string", description: "e.g. مصروفات, وزن, مبيعات" },
          rows: { type: "array", minItems: 1, maxItems: 200, items: { type: "object", properties: { date: { type: "string", description: "YYYY-MM-DD" }, fields: FIELDS }, required: ["fields"], additionalProperties: false } },
        },
        required: ["list", "rows"],
        additionalProperties: false,
      },
      preview: (a) => String(a.list ?? ""),
      async run(a) {
        const list = String(a.list).trim().slice(0, 60);
        const rows = (a.rows as { date?: string; fields: unknown }[]).map((r) => ({ at: day(r.date, today()), data: cleanFields(r.fields) })).filter((r) => Object.keys(r.data).length);
        if (!list || !rows.length) throw new Error("Give a list name and at least one row with fields.");
        const r = await db<{ ok: boolean; ids?: number[]; max?: number }>({ do: "rec_add", list, rows, max: o.max });
        if (!r.ok) throw new Error(`The user's pass keeps up to ${r.max} entries and they are used up. They can delete old ones in My space, or get a bigger pass.`);
        return { text: `Saved ${rows.length} in "${list}" (ids ${r.ids?.join(", ")}): ${JSON.stringify(rows).slice(0, 1_500)}`, space: card(list, rows.length === 1 ? Object.values(rows[0].data).join(" · ") : `+${rows.length}`) };
      },
    },
    {
      name: "record_query",
      description:
        "Read or total one of the user's lists. Totals, averages and groups are computed exactly here: never add up rows yourself. group_by: a column, or day / month / year. where: column → text it contains, or an exact number. " +
        'Example (spent on petrol per month this year): {"list": "مصروفات", "from": "2027-01-01", "where": {"البند": "بنزين"}, "measure": "المبلغ", "group_by": "month", "rows": 0}.',
      parameters: {
        type: "object",
        properties: {
          list: { type: "string" },
          from: { type: "string", description: "YYYY-MM-DD" },
          to: { type: "string", description: "YYYY-MM-DD" },
          where: { type: "object", additionalProperties: true },
          measure: { type: "string", description: "Numeric column to total." },
          group_by: { type: "string" },
          rows: { type: "integer", minimum: 0, maximum: 100, description: "How many entries to show too, newest first (default 10; 0 = totals only)." },
        },
        required: ["list"],
        additionalProperties: false,
      },
      maxResultChars: 9_000,
      preview: (a) => String(a.list ?? ""),
      async run(a) {
        const list = String(a.list).trim();
        const rows = await db<RecordRow[]>({ do: "rec_rows", list, ...(a.from ? { from: day(a.from, today()) } : {}), ...(a.to ? { to: day(a.to, today()) } : {}) });
        if (!rows.length && !o.lists.some((l) => l.name === list)) return { text: `There is no list called "${list}". Lists: ${o.lists.map((l) => l.name).join(", ") || "none yet"}.` };
        const r = summarize(rows, { where: a.where as Record<string, unknown> | undefined, measure: a.measure as string | undefined, group_by: a.group_by as string | undefined });
        const shown = r.kept.slice(0, typeof a.rows === "number" ? a.rows : 10).map((x) => ({ id: x.id, date: x.at, ...x.data }));
        return { text: JSON.stringify({ list, total: r.all, ...(r.groups ? { groups: r.groups.slice(0, 60) } : {}), ...(shown.length ? { entries: shown } : {}) }), space: card(list) };
      },
    },
    {
      name: "record_change",
      description: "Correct or delete entries by the id record_add or record_query gave. fields: only the columns that change. To delete a whole list, tell the user to do it in My space.",
      parameters: {
        type: "object",
        properties: { id: { type: "integer" }, fields: FIELDS, date: { type: "string", description: "YYYY-MM-DD" }, delete_ids: { type: "array", items: { type: "integer" }, maxItems: 100 } },
        additionalProperties: false,
      },
      async run(a) {
        if (Array.isArray(a.delete_ids) && a.delete_ids.length) {
          const r = await db<{ n: number }>({ do: "rec_delete", ids: a.delete_ids });
          return { text: `Deleted ${r.n}.` };
        }
        if (typeof a.id !== "number") throw new Error("Give id, or delete_ids.");
        const r = await db<{ ok: boolean }>({ do: "rec_update", id: a.id, data: cleanFields(a.fields), ...(a.date ? { at: day(a.date, today()) } : {}) });
        if (!r.ok) throw new Error("No entry with that id. Use record_query to find it.");
        return { text: "Changed." };
      },
    },
    {
      name: "space_overview",
      description: "Everything the user keeps in My space (مساحتي): record lists, flashcard decks and published pages. For questions like \"what do I have saved?\"; tell them, and add what you remember about them.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
      async run() {
        return { text: JSON.stringify(await db<Record<string, unknown>>({ do: "summary" })) };
      },
    },
  ];
  return tools.map(inOrder);
}

/** What the model knows about the lists without a call. */
export function recordsText(lists: RecordList[]): string {
  if (!lists.length) return "";
  return `\n\n# Records\nLists the user keeps with you (records group). Add to and answer from these:\n${lists
    .slice(0, 15)
    .map((l) => `- ${l.name} (${l.fields.join(", ")}; ${l.n} entries, last ${l.last})`)
    .join("\n")}`;
}
