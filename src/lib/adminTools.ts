/** The owner's tools: shared words and sums (the page, the morning report and the server use the same ones). */
import type { UILang } from "@/lib/i18n";
import { money } from "@/lib/adminUsers";

export const GIFTS = { messages: [5, 10, 25, 50], days: [1, 2, 3] } as const;
export type GiftKind = keyof typeof GIFTS;
export const isGift = (what: unknown, n: unknown): what is GiftKind => (what === "messages" || what === "days") && (GIFTS[what] as readonly number[]).includes(n as number);

/** What the person reads when they open Zamil. */
export function giftNote(what: GiftKind, n: number): { ar: string; en: string } {
  return what === "messages"
    ? { ar: `هدية من زميل 🎁 أضفنا لك ${n} ${n <= 10 ? "رسائل" : "رسالة"} إضافية، صالحة 30 يومًا.`, en: `A gift from Zamil 🎁 We added ${n} extra messages for you, valid for 30 days.` }
    : { ar: `هدية من زميل 🎁 باقتك مفتوحة الآن لمدة ${n === 1 ? "يوم إضافي" : n === 2 ? "يومين إضافيين" : `${n} أيام إضافية`}. جرّب الصور والبحث.`, en: `A gift from Zamil 🎁 ${n === 1 ? "One extra day" : `${n} extra days`} of your pass, starting now. Try pictures and web search.` };
}

export interface DayReport {
  day: string;
  new_users: number;
  active: number;
  messages: number;
  images: number;
  micros: number;
  micros_usual: number;
  sales: number;
  pi: number;
  unfinished: number;
  errors: number;
  alerts: number;
}

/** What is unusual about a day; empty on a normal one. */
export function oddities(r: DayReport, lang: UILang): string[] {
  const ar = lang === "ar";
  return [
    r.micros > 100_000 && r.micros > 3 * Number(r.micros_usual) && (ar ? "التكلفة أعلى من المعتاد بكثير" : "cost far above usual"),
    r.unfinished > 0 && (ar ? `عمليات شراء لم تكتمل: ${r.unfinished}` : `${r.unfinished} unfinished purchase${r.unfinished > 1 ? "s" : ""}`),
    r.errors >= 5 && (ar ? `أخطاء ظهرت للناس: ${r.errors}` : `${r.errors} errors people saw`),
    r.alerts > 0 && (ar ? `تنبيهات أمان: ${r.alerts}` : `${r.alerts} security alert${r.alerts > 1 ? "s" : ""}`),
  ].filter(Boolean) as string[];
}

/** One short notification. */
export function reportText(r: DayReport, lang: UILang): string {
  const odd = oddities(r, lang);
  const pi = Number(r.pi).toLocaleString("en-US", { maximumFractionDigits: 2 });
  return lang === "ar"
    ? `أمس: ${r.new_users} مستخدم جديد، ${r.active} نشط، ${r.messages} رسالة. المبيعات: ${r.sales} (${pi} π). التكلفة: ${money(Number(r.micros))}.${odd.length ? ` انتبه: ${odd.join("، ")}.` : ""}`
    : `Yesterday: ${r.new_users} new, ${r.active} active, ${r.messages} messages. Sales: ${r.sales} (${pi} π). Cost: ${money(Number(r.micros))}.${odd.length ? ` Look at: ${odd.join(", ")}.` : ""}`;
}

export interface CalcData {
  messages: number;
  message_micros: number;
  searches: number;
  search_micros: number;
  active_days: number;
  pass_messages: number;
}
export interface PlanDraft {
  usd: number;
  days: number;
  message: number;
  image: number;
  search: number;
}
export interface UnitCost {
  message: number;
  image: number;
  search: number;
}
/** What one unit costs us (micro-dollars): measured when there is enough of it, our careful estimate until then. */
export function unitCosts(c: CalcData, image: number): UnitCost {
  const per = (sum: number, n: number, few: number, guess: number) => (Number(n) >= few ? Math.round(Number(sum) / Number(n)) : guess);
  return { message: per(c.message_micros, c.messages, 100, 2_600), image, search: per(c.search_micros, c.searches, 30, 5_500) };
}
/** Profit of one pass when people use `share` (0-1) of its daily limits. */
export function planProfit(p: PlanDraft, u: UnitCost, share: number): { cost: number; profit: number; margin: number } {
  const cost = ((p.message * u.message + p.image * u.image + p.search * u.search) * p.days * share) / 1e6;
  return { cost, profit: p.usd - cost, margin: p.usd > 0 ? (p.usd - cost) / p.usd : 0 };
}

/** Names never leave for the AI provider: people are P1, P2… in the question and the numbers, and get their names back in the answer. */
export function hideNames<T extends { uid?: string; username?: string | null }>(people: T[], question: string) {
  const names = people.map((p) => p.username ?? "");
  const rows = people.map((p, i) => {
    const row: Record<string, unknown> = { person: `P${i + 1}`, ...p };
    delete row.uid;
    delete row.username;
    return row;
  });
  let asked = question;
  // Longer names first, so one name inside another isn't cut.
  for (const [n, i] of names.map((n, i) => [n, i] as const).filter(([n]) => n.length > 2).sort((a, b) => b[0].length - a[0].length)) {
    asked = asked.replace(new RegExp(`@?${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "gi"), `P${i + 1}`);
  }
  return { rows, asked, restore: (text: string) => text.replace(/\bP(\d{1,3})\b/g, (m, n: string) => (names[Number(n) - 1] ? `@${names[Number(n) - 1]}` : m)) };
}
