/** Words and small helpers of the "My space" screen (website and app). */
import type { UILang } from "@/lib/i18n";
import { toNumber } from "@/lib/numbers";

export interface SpaceSummary {
  lists: { name: string; n: number; last: string; fields: string[] }[];
  decks: { id: string; name: string; cards: number; due: number }[];
  pages: { id: string; title: string; views: number; hidden: boolean; at: string }[];
  site: string;
}
export interface SpaceRow {
  id: number;
  at: string;
  data: Record<string, string | number>;
}
export interface StudyCard {
  id: number;
  q: string;
  a: string;
  deck: string;
}
export type SpaceTab = "records" | "cards" | "pages";

export const SPACE_TEXT = {
  en: {
    tabs: { records: "Records", cards: "Study cards", pages: "Pages" },
    noRecords: "Nothing written down yet",
    recordsHint: "Tell Zamil in any chat: “write down 150 for fuel”, then ask “how much did I spend this month?”",
    noCards: "No study cards yet",
    cardsHint: "Attach a lesson and say: “make study cards from this”.",
    noPages: "No published pages yet",
    pagesHint: "Ask Zamil for a calculator, menu or invitation page, then tap Publish on it.",
    entries: "{n} entries · last {d}",
    back: "Back",
    month: "This month",
    all: "All",
    date: "Date",
    export: "Download CSV",
    drop: "Delete the list",
    dropSure: "Delete this list and all its entries? This can't be undone.",
    del: "Delete",
    cancel: "Cancel",
    cards: "{n} cards",
    due: "{n} to review",
    none: "Nothing due today",
    review: "Review",
    again: "Go through all",
    show: "Show the answer",
    forgot: "Forgot",
    hard: "Hard",
    knew: "Knew it",
    done: "Done for today",
    doneHint: "Forgotten cards come back soon, known ones later.",
    deckSure: "Delete this deck and its cards?",
    views: "{n} views",
    hidden: "Hidden after reports",
    open: "Open",
    copy: "Copy link",
    copied: "Copied",
    pageSure: "Take this page down? Its link will stop working.",
    publish: "Publish",
    publishing: "Checking…",
    published: "Published. The link is copied.",
    paid: "Publishing is part of the paid passes, up to your pass's limit.",
    refused: "This page can't be published.",
    err: "Couldn't connect. Please try again.",
    viewRecords: "See the list",
    viewDeck: "Start reviewing",
  },
  ar: {
    tabs: { records: "السجلات", cards: "بطاقات المذاكرة", pages: "الصفحات" },
    noRecords: "لا توجد سجلات بعد",
    recordsHint: "قل لزميل في أي محادثة: «سجّل 150 بنزين»، وبعدها اسأل: «صرفت كام الشهر ده؟»",
    noCards: "لا توجد بطاقات بعد",
    cardsHint: "أرفق الدرس وقل: «اعملي بطاقات مذاكرة من ده».",
    noPages: "لا توجد صفحات منشورة بعد",
    pagesHint: "اطلب من زميل حاسبة أو منيو أو دعوة، ثم اضغط «نشر» عليها.",
    entries: "عدد التسجيلات: {n} · آخرها {d}",
    back: "رجوع",
    month: "هذا الشهر",
    all: "الكل",
    date: "التاريخ",
    export: "تنزيل CSV",
    drop: "حذف السجل",
    dropSure: "حذف هذا السجل وكل ما فيه؟ لا يمكن التراجع.",
    del: "حذف",
    cancel: "إلغاء",
    cards: "البطاقات: {n}",
    due: "للمراجعة: {n}",
    none: "لا شيء للمراجعة اليوم",
    review: "راجع",
    again: "مرّ على الكل",
    show: "اعرض الإجابة",
    forgot: "نسيت",
    hard: "صعبة",
    knew: "عرفتها",
    done: "خلصت مراجعة اليوم",
    doneHint: "البطاقات التي نسيتها ترجع قريبًا، والتي عرفتها ترجع لاحقًا.",
    deckSure: "حذف هذه المجموعة وبطاقاتها؟",
    views: "المشاهدات: {n}",
    hidden: "مخفية بعد بلاغات",
    open: "فتح",
    copy: "نسخ الرابط",
    copied: "تم النسخ",
    pageSure: "إلغاء نشر هذه الصفحة؟ سيتوقف رابطها.",
    publish: "نشر",
    publishing: "جارٍ الفحص…",
    published: "تم النشر، والرابط منسوخ.",
    paid: "نشر الصفحات متاح في الباقات المدفوعة، حتى حد باقتك.",
    refused: "لا يمكن نشر هذه الصفحة.",
    err: "تعذّر الاتصال. حاول مرة أخرى.",
    viewRecords: "عرض السجل",
    viewDeck: "ابدأ المراجعة",
  },
} as const satisfies Record<UILang, unknown>;

/** Columns that are mostly numbers, with their totals (this month and overall). */
export function totals(rows: SpaceRow[], fields: string[], month: string): { field: string; month: number; all: number }[] {
  return fields.flatMap((field) => {
    const nums = rows.flatMap((r) => (r.data[field] === undefined ? [] : [{ at: r.at, n: toNumber(r.data[field]) }]));
    const good = nums.filter((x): x is { at: string; n: number } => x.n !== null);
    if (!good.length || good.length < nums.length * 0.6) return [];
    const add = (l: typeof good) => Math.round(l.reduce((s, x) => s + x.n, 0) * 100) / 100;
    return [{ field, all: add(good), month: add(good.filter((x) => x.at.startsWith(month))) }];
  });
}

export function toCsv(rows: SpaceRow[], fields: string[], dateLabel: string): string {
  // A leading = + - @ would run as a formula in a spreadsheet.
  const cell = (v: unknown) => `"${String(v ?? "").replace(/^([=+@]|-(?!\d))/, "'$1").replace(/"/g, '""')}"`;
  return `\ufeff${[[dateLabel, ...fields], ...rows.map((r) => [r.at, ...fields.map((f) => r.data[f])])].map((r) => r.map(cell).join(",")).join("\r\n")}`;
}
export const fieldsOf = (rows: SpaceRow[]) => [...new Set(rows.flatMap((r) => Object.keys(r.data)))].slice(0, 12);
