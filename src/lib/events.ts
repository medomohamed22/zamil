/**
 * Usage counts for the owner's dashboard. An event is only a name (which
 * feature, which limit): never a message, a file name or anything typed.
 */
import type { UILang } from "@/lib/i18n";

/** What the website and the app may report themselves; everything else is counted on the server. */
export const CLIENT_EVENTS = ["open", "view_plans", "view_assistants", "view_library", "view_projects", "view_tasks", "view_space", "studio_export", "voice", "stopped", "liked", "disliked", "welcome_work", "welcome_study", "welcome_marketing", "welcome_writing", "welcome_contracts", "welcome_everyday", "welcome_example", "welcome_skip"] as const;
export type ClientEvent = (typeof CLIENT_EVENTS)[number];

const TOOL_FEATURE: Record<string, string> = {
  generate_image: "image",
  edit_image: "image_edit",
  design_compose: "image_edit",
  edit_design: "image_edit",
  edit_made_file: "file_make",
  change_media: "media_edit",
  create_pdf: "file_make",
  create_docx: "file_make",
  create_xlsx: "file_make",
  create_pptx: "file_make",
  create_mini_app: "mini_app",
  edit_mini_app: "mini_app",
  run_code: "code",
  web_search: "search",
  web_fetch: "web_read",
  search_files: "library",
  memory_save: "memory",
  schedule_create: "reminder",
  start_background_task: "task",
  deep_research: "research",
  ask_expert: "expert",
  load_skill: "skill",
  save_skill: "skill",
  draft_email: "email",
  search_chats: "chat_search",
  record_add: "records",
  record_query: "records",
  edit_document: "file_edit",
  edit_sheet: "file_edit",
  edit_pdf: "file_edit",
  flashcards_create: "cards",
  publish_page: "publish",
  create_scene: "studio",
  computer_list: "computer",
  computer_find: "computer",
  computer_read: "computer",
  computer_write: "computer",
  computer_edit: "computer",
  computer_move: "computer",
  computer_python: "computer",
  computer_pictures: "computer",
  project_write: "code_project",
  remove_background: "cutout",
  edit_scene: "studio",
  edit_media: "media_edit",
  places: "places",
};

/** The features one reply used, each once. */
export function featuresOf(o: { tools: string[]; photos?: boolean; documents?: boolean; assistant?: boolean; steered?: boolean; deep?: boolean }): string[] {
  const out = new Set(["chat"]);
  for (const t of o.tools) {
    const f = TOOL_FEATURE[t] ?? (t.startsWith("image_") ? "image_edit" : t.startsWith("COMPOSIO_") ? "apps" : null);
    if (f) out.add(f);
  }
  if (o.photos) out.add("photo_in");
  if (o.documents) out.add("doc_in");
  if (o.assistant) out.add("assistant");
  if (o.steered) out.add("steer");
  if (o.deep) out.add("deep");
  return [...out];
}

export type EventGroup = "feature" | "stop" | "error" | "place" | "device" | "welcome" | "other";
export function groupOf(event: string): EventGroup {
  if (event.startsWith("stop_") || event === "stopped" || event === "disliked") return "stop";
  if (event.startsWith("err_")) return "error";
  if (event.startsWith("view_")) return "place";
  if (event.startsWith("welcome_")) return "welcome";
  if (event.startsWith("open_")) return "device";
  return event === "pay_start" || event === "login" || event === "liked" ? "other" : "feature";
}

const NAMES: Record<string, [en: string, ar: string]> = {
  chat: ["Chat", "المحادثة"],
  image: ["Make images", "عمل صور"],
  image_edit: ["Edit images", "تعديل الصور"],
  file_make: ["Make files", "عمل ملفات"],
  mini_app: ["Interactive pages", "صفحات تفاعلية"],
  code: ["Data & code", "تحليل بيانات وكود"],
  search: ["Web search", "بحث في الويب"],
  web_read: ["Read a link", "قراءة رابط"],
  apps: ["Connected apps", "التطبيقات المربوطة"],
  library: ["File library", "مكتبة الملفات"],
  library_add: ["Added to the library", "رفع ملف للمكتبة"],
  assistant: ["Assistants", "المساعدون"],
  assistant_new: ["Made an assistant", "إنشاء مساعد"],
  records: ["Records", "السجلات"],
  file_edit: ["Edit their files", "تعديل ملفاتهم"],
  cards: ["Study cards", "بطاقات المذاكرة"],
  publish: ["Published pages", "نشر صفحات"],
  code_project: ["Code projects", "مشاريع كود"],
  cutout: ["Background removal", "إزالة خلفية"],
  computer: ["Windows files", "ملفات الكمبيوتر"],
  studio: ["Motion & design", "موشن وتصميم"],
  media_edit: ["Video editing", "مونتاج"],
  studio_export: ["Studio exports", "تصدير من الاستوديو"],
  places: ["Places", "الأماكن"],
  view_space: ["My space", "مساحتي"],
  memory: ["Memory", "الذاكرة"],
  reminder: ["Reminders & schedules", "تذكيرات ومواعيد"],
  task: ["Background tasks", "مهام خلفية"],
  agent_mode: ["Agent mode", "وضع Agent"],
  research: ["Deep research", "بحث عميق"],
  expert: ["Expert answers", "ردود الخبير"],
  deep: ["Deep answers", "ردود عميقة"],
  skill: ["Skills", "المهارات"],
  email: ["Email drafts", "كتابة رسائل"],
  chat_search: ["Search old chats", "البحث في المحادثات"],
  photo_in: ["Sent a photo", "إرسال صورة"],
  doc_in: ["Sent a file", "إرسال ملف"],
  steer: ["Added during a reply", "الكتابة أثناء الرد"],
  voice: ["Voice mode", "الوضع الصوتي"],
  stop_trial: ["Free messages finished", "خلصت الرسائل المجانية"],
  stop_long: ["Message too long for free", "رسالة أطول من المجاني"],
  stop_budget: ["Pass spending limit", "حد تكلفة الباقة"],
  stop_rate: ["Too many messages at once", "رسائل كتير بسرعة"],
  stop_message: ["Daily messages finished", "خلصت رسائل اليوم"],
  stop_image: ["Images finished or paid", "الصور خلصت أو مدفوعة"],
  stop_code: ["Code runs finished", "تشغيل الكود خلص"],
  stop_search: ["Searches finished", "البحث خلص"],
  stop_smart: ["Expert answers finished", "ردود الخبير خلصت"],
  stop_deep: ["Deep answers finished", "الردود العميقة خلصت"],
  stop_app: ["App actions finished", "إجراءات التطبيقات خلصت"],
  stopped: ["Stopped a reply", "أوقف الرد"],
  disliked: ["Disliked a reply", "رد لم يعجبه"],
  welcome_work: ["Work & accounts", "شغل وحسابات"],
  welcome_study: ["Studying", "مذاكرة"],
  welcome_marketing: ["Marketing", "تسويق ومحتوى"],
  welcome_writing: ["Writing", "كتابة وتصحيح"],
  welcome_contracts: ["Contracts & papers", "عقود وأوراق"],
  welcome_everyday: ["Everyday life", "حياتي اليومية"],
  welcome_example: ["Started with an example", "بدأ بمثال جاهز"],
  welcome_skip: ["Skipped", "تخطّى"],
  view_plans: ["Plans", "الباقات"],
  view_assistants: ["Assistants & files", "المساعدون والملفات"],
  view_library: ["Library", "المكتبة"],
  view_projects: ["Projects", "المشاريع"],
  view_tasks: ["Tasks", "المهام"],
  login: ["Signed in", "تسجيل دخول"],
  liked: ["Liked a reply", "رد أعجبه"],
  pay_start: ["Started paying", "بدأ الدفع"],
  open_web: ["Website", "الموقع"],
  open_pi: ["Pi Browser", "Pi Browser"],
  open_android: ["Android app", "تطبيق Android"],
};
export function eventName(event: string, lang: UILang): string {
  const n = NAMES[event];
  if (n) return n[lang === "ar" ? 1 : 0];
  if (event.startsWith("err_")) return `${lang === "ar" ? "خطأ" : "Error"}: ${event.slice(4)}`;
  return event;
}

export interface InsightEvent {
  event: string;
  users: number;
  n: number;
  prev: number;
  paid_after: number;
}
export interface Insights {
  days: number;
  since: string | null;
  active: number;
  active_prev: number;
  funnel: Record<"signup" | "chat" | "trial_done" | "plans" | "checkout" | "paid", number>;
  returned: { of: number; n: number };
  conversion: { users: number; payers: number; renewed: number; active_now: number; lapsed: number; days_to_pay: number | null };
  events: InsightEvent[];
}

export const FUNNEL: { key: keyof Insights["funnel"]; en: string; ar: string }[] = [
  { key: "signup", en: "Signed in", ar: "سجّل دخول" },
  { key: "chat", en: "Sent a message", ar: "بعت رسالة" },
  { key: "trial_done", en: "Used all free messages", ar: "خلّص الرسائل المجانية" },
  { key: "plans", en: "Saw the plans", ar: "شاف الباقات" },
  { key: "checkout", en: "Started paying", ar: "بدأ الدفع" },
  { key: "paid", en: "Paid", ar: "دفع" },
];

/** The step that loses the most people (null while there are too few to say). */
export function biggestDrop(f: Insights["funnel"]): keyof Insights["funnel"] | null {
  if (f.signup < 10) return null;
  let worst: keyof Insights["funnel"] | null = null;
  let lost = 0;
  // Someone can pay without finishing the trial, so that step isn't a gate.
  const gates = FUNNEL.filter((s) => s.key !== "trial_done");
  for (let i = 1; i < gates.length; i++) {
    const d = f[gates[i - 1].key] - f[gates[i].key];
    if (d > lost) {
      lost = d;
      worst = gates[i].key;
    }
  }
  return worst;
}
