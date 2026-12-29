/** What the owner's page shows about people: daily totals and times (see zamil_admin_users in the database). */
import type { UILang } from "@/lib/i18n";

export const USER_FILTERS = ["all", "active", "pass", "free", "paid", "silent", "trial_done", "saw_plans", "stalled", "expiring", "lapsed"] as const;
export type UserFilter = (typeof USER_FILTERS)[number];
export const USER_SORTS = ["last", "new", "cost"] as const;
export type UserSort = (typeof USER_SORTS)[number];

export interface AdminUserRow {
  uid: string;
  username: string | null;
  tier: string;
  plan_until: string | null;
  created_at: string;
  last_seen_at: string;
  /** The last 30 days. */
  messages: number;
  images: number;
  micros: number;
  /** All time. */
  payments: number;
  paid_pi: number;
  paid_usd: number;
  all_micros: number;
}

export interface AdminUserDetail {
  user: {
    uid: string;
    username: string | null;
    tier: string;
    plan_until: string | null;
    network: string | null;
    created_at: string;
    last_seen_at: string;
    free_used: number;
    extra_messages: number;
    extra_messages_until: string | null;
    extra_images: number;
    extra_images_until: string | null;
    notify: boolean;
  };
  paid: { n: number; pi: number; usd: number };
  costs: { kind: string; micros: number; calls: number; all_micros: number }[];
  days: { day: string; messages: number; images: number; searches: number; apps: number; micros: number }[];
  events: { event: string; n: number; day: string; last_at: string | null }[];
  has: Record<"chats" | "files" | "assistants" | "schedules" | "pages" | "skills", number>;
  timeline: { at: string; what: string; item: string | null; status: string | null; pi: number | null; usd: number | null; micros: number | null }[];
}

const COST: Record<string, [en: string, ar: string]> = {
  chat: ["Chat replies", "ردود المحادثة"],
  image: ["Pictures", "الصور"],
  search: ["Web searches", "البحث في الويب"],
  research: ["Deep research", "البحث العميق"],
  expert: ["Expert answers", "ردود الخبير"],
  memory: ["Memory", "الذاكرة"],
  summary: ["Chat summaries", "تلخيص المحادثات"],
  review: ["Checking the work", "مراجعة العمل"],
  plan: ["Planning", "التخطيط"],
  admin: ["Your questions here", "أسئلتك هنا"],
  read: ["Reading files", "قراءة الملفات"],
  assistant: ["Making assistants", "إنشاء المساعدين"],
  publish: ["Checking pages", "فحص الصفحات"],
};
export const costName = (kind: string, lang: UILang): string => COST[kind]?.[lang === "ar" ? 1 : 0] ?? kind;

const ITEM: Record<string, [en: string, ar: string]> = {
  weekly: ["Weekly", "أسبوعي"],
  plus: ["Plus", "بلس"],
  pro: ["Pro", "برو"],
  free: ["Free", "مجاني"],
  images: ["+50 images", "+50 صورة"],
};
export function itemLabel(item: string, lang: UILang): string {
  const msgs = /^msgs(\d+)$/.exec(item)?.[1];
  if (msgs) return lang === "ar" ? `+${msgs} رسالة` : `+${msgs} messages`;
  return ITEM[item]?.[lang === "ar" ? 1 : 0] ?? item;
}

/** Real money, exact enough for very small amounts. */
export const money = (micros: number): string => {
  const usd = micros / 1e6;
  return `$${usd === 0 ? "0" : usd < 0.01 ? usd.toFixed(4) : usd < 1 ? usd.toFixed(3) : usd.toFixed(2)}`;
};
