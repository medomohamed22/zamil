/** Icon + label per tool step (shared by the website and the Android app). */
import { isBeta } from "@/lib/edition";
import type { UILang } from "@/lib/i18n";
import type { IconName } from "@/components/icons";
import { appActionLabel } from "./appActions";

/** Icon + label per tool. Unknown tools fall back to a generic label. */
export const TOOL_META: Record<string, { icon: IconName; en: string; ar: string }> = {
  web_search: { icon: "globe", en: "Searched the web", ar: "بحث في الويب" },
  deep_research: { icon: "search", en: "Deep research", ar: "بحث عميق" },
  search_chats: { icon: "search", en: "Searched your chats", ar: "بحث في محادثاتك" },
  start_background_task: { icon: "list", en: "Started a background task", ar: "بدء مهمة في الخلفية" },
  schedule_create: { icon: "clock", en: "Scheduled", ar: "ضبط موعد" },
  schedule_list: { icon: "clock", en: "Checked schedules", ar: "مراجعة المواعيد" },
  schedule_delete: { icon: "trash", en: "Deleted a schedule", ar: "حذف موعد" },
  save_skill: { icon: "book", en: "Saved a skill", ar: "حفظ مهارة" },
  create_mini_app: { icon: "code", en: "Built a live page", ar: "بناء صفحة تفاعلية" },
  edit_mini_app: { icon: "edit", en: "Edited the page", ar: "تعديل الصفحة" },
  read_mini_app: { icon: "code", en: "Read the page's code", ar: "قراءة كود الصفحة" },
  create_scene: { icon: "video", en: "Drew the scene", ar: "رسم المشهد" },
  edit_scene: { icon: "edit", en: "Improved the scene", ar: "تعديل المشهد" },
  read_scene: { icon: "code", en: "Read the scene", ar: "قراءة المشهد" },
  edit_media: { icon: "video", en: "Edited the video", ar: "مونتاج الفيديو" },
  project_write: { icon: "code", en: "Wrote the project", ar: "كتابة المشروع" },
  project_edit: { icon: "edit", en: "Changed the project", ar: "تعديل المشروع" },
  project_read: { icon: "code", en: "Read the project", ar: "قراءة المشروع" },
  remove_background: { icon: "image", en: "Removed the background", ar: "إزالة الخلفية" },
  computer_list: { icon: "folder", en: "Looked in the folder", ar: "الاطلاع على المجلد" },
  computer_find: { icon: "search", en: "Searched your files", ar: "بحث في ملفاتك" },
  computer_read: { icon: "file", en: "Read a file", ar: "قراءة ملف" },
  computer_open: { icon: "file", en: "Opened a file", ar: "فتح ملف" },
  computer_write: { icon: "download", en: "Saved to your computer", ar: "حفظ على جهازك" },
  computer_edit: { icon: "edit", en: "Changed a file", ar: "تعديل ملف" },
  computer_move: { icon: "folder", en: "Moved files", ar: "نقل الملفات" },
  computer_delete: { icon: "trash", en: "Moved to the Recycle Bin", ar: "نقل إلى سلة المهملات" },
  computer_undo: { icon: "refresh", en: "Undid the change", ar: "التراجع عن التغيير" },
  computer_python: { icon: "code", en: "Worked on your files", ar: "معالجة ملفاتك" },
  computer_pictures: { icon: "image", en: "Processed the pictures", ar: "معالجة الصور" },
  ask_expert: { icon: "brain", en: "Asked the expert", ar: "استشارة الخبير" },
  web_fetch: { icon: "link", en: "Read a web page", ar: "قراءة صفحة ويب" },
  read_file: { icon: "file", en: "Read a file", ar: "قراءة ملف" },
  create_pdf: { icon: "file", en: "Created a PDF", ar: "إنشاء ملف PDF" },
  create_docx: { icon: "file", en: "Created a Word document", ar: "إنشاء مستند Word" },
  create_xlsx: { icon: "file", en: "Created a spreadsheet", ar: "إنشاء جدول Excel" },
  create_pptx: { icon: "file", en: "Created a presentation", ar: "إنشاء عرض PowerPoint" },
  draft_email: { icon: "mail", en: "Drafted a message", ar: "كتابة مسودة" },
  generate_image: { icon: "image", en: "Generated an image", ar: "توليد صورة" },
  edit_image: isBeta() ? { icon: "image", en: "Drew the change with AI", ar: "رسم التغيير بالذكاء الاصطناعي" } : { icon: "image", en: "Edited an image", ar: "تعديل صورة" },
  generate_video: { icon: "video", en: "Generated a video", ar: "توليد فيديو" },
  load_skill: { icon: "book", en: "Loaded a skill", ar: "تحميل مهارة" },
  todo_write: { icon: "list", en: "Updated the plan", ar: "تحديث خطة العمل" },
  calculate: { icon: "code", en: "Calculated", ar: "عملية حسابية" },
  image_add_text: { icon: "edit", en: "Wrote text on the image", ar: "كتابة نص على الصورة" },
  image_shape: { icon: "image", en: "Drew a shape", ar: "رسم شكل على الصورة" },
  image_overlay: { icon: "image", en: "Placed an overlay", ar: "تركيب صورة فوق صورة" },
  image_adjust: { icon: "image", en: "Adjusted colors", ar: "ضبط الألوان والإضاءة" },
  image_crop_resize: { icon: "image", en: "Cropped / resized", ar: "قص وتغيير المقاس" },
  image_collage: { icon: "image", en: "Made a collage", ar: "تجميع الصور" },
  edit_design: { icon: "edit", en: "Changed the design", ar: "تعديل التصميم" },
  edit_made_file: { icon: "edit", en: "Changed the file", ar: "تعديل الملف" },
  change_media: { icon: "edit", en: "Changed the montage", ar: "تعديل المونتاج" },
  compact_memory: { icon: "check", en: "Tidied this chat's memory", ar: "ترتيب ذاكرة المحادثة" },
  edit_photo: { icon: "edit", en: "Edited the original photo", ar: "تعديل على الصورة الأصلية" },
  change_design: { icon: "edit", en: "Changed the design", ar: "تعديل التصميم" },
  find_images: { icon: "image", en: "Found photos on the web", ar: "البحث عن صور من الإنترنت" },
  brand_kit: { icon: "folder", en: "Built the brand set", ar: "تجهيز الهوية الكاملة" },
  mockup: { icon: "image", en: "Placed it on real things", ar: "وضع التصميم على أشياء حقيقية" },
  make_like: { icon: "edit", en: "Designed in that style", ar: "تصميم بنفس الروح" },
  photo_batch: { icon: "image", en: "Worked on all the photos", ar: "معالجة كل الصور" },
  product_ad: { icon: "image", en: "Made the product ad", ar: "تجهيز إعلان المنتج" },
  find_logo: { icon: "image", en: "Found the official logo", ar: "إحضار اللوجو الرسمي" },
  make_logo: { icon: "edit", en: "Designed the logo", ar: "تصميم الشعار" },
  make_design: { icon: "image", en: "Made the design", ar: "إنشاء التصميم" },
  print_ready: { icon: "file", en: "Prepared for the print shop", ar: "تجهيز ملف المطبعة" },
  workshop: { icon: "edit", en: "Worked on the file", ar: "العمل على الملف" },
  connect_site: { icon: "sparkle", en: "Prepared the connection", ar: "تجهيز الربط" },
  find_site_tools: { icon: "search", en: "Looked at the site's tools", ar: "البحث في أدوات الموقع" },
  use_site_tool: { icon: "sparkle", en: "Used the site", ar: "استخدام الموقع" },
  show_site_picture: { icon: "image", en: "Brought the picture", ar: "إحضار الصورة" },
  design_compose: { icon: "sparkle", en: "Composed a design", ar: "تصميم بطبقات" },
  view_image: { icon: "eye", en: "Checked the image", ar: "مراجعة الصورة" },
  weather: { icon: "globe", en: "Checked the weather", ar: "حالة الطقس" },
  prayer_times: { icon: "clock", en: "Prayer times", ar: "مواقيت الصلاة" },
  currency_convert: { icon: "globe", en: "Converted currency", ar: "تحويل العملات" },
  wikipedia: { icon: "book", en: "Looked up Wikipedia", ar: "البحث في ويكيبيديا" },
  news: { icon: "globe", en: "Read the news", ar: "قراءة الأخبار" },
  datetime: { icon: "clock", en: "Checked date/time", ar: "حساب التاريخ والوقت" },
  convert_units: { icon: "code", en: "Converted units", ar: "تحويل الوحدات" },
  chart: { icon: "image", en: "Drew a chart", ar: "رسم بياني" },
  qr_code: { icon: "image", en: "Made a QR code", ar: "رمز QR" },
  think: { icon: "brain", en: "Thought it through", ar: "تفكير" },
  run_steps: { icon: "code", en: "Several steps at once", ar: "عدة خطوات معًا" },
  run_code: { icon: "code", en: "Ran code", ar: "تشغيل كود" },
  load_tools: { icon: "list", en: "Loaded tools", ar: "تحميل أدوات" },
  memory_save: { icon: "brain", en: "Saved to memory", ar: "حفظ في الذاكرة" },
  memory_forget: { icon: "brain", en: "Removed from memory", ar: "حذف من الذاكرة" },
  pi_price: { icon: "globe", en: "Checked the Pi price", ar: "سعر Pi الآن" },
  // Connected apps (Composio)
  COMPOSIO_SEARCH_TOOLS: { icon: "link", en: "Getting your app ready", ar: "تجهيز التطبيق" },
  COMPOSIO_GET_TOOL_SCHEMAS: { icon: "link", en: "Getting your app ready", ar: "تجهيز التطبيق" },
  COMPOSIO_MULTI_EXECUTE_TOOL: { icon: "link", en: "Used your app", ar: "استخدام تطبيقك" },
  COMPOSIO_MANAGE_CONNECTIONS: { icon: "link", en: "Connecting an app", ar: "ربط تطبيق" },
  COMPOSIO_WAIT_FOR_CONNECTIONS: { icon: "link", en: "Waiting for the app", ar: "انتظار التطبيق" },
};

/** Tools whose detail is shown as words, not as the raw value. */
const APP_ACTION_TOOL = "COMPOSIO_MULTI_EXECUTE_TOOL";

export function toolLabel(name: string, lang: UILang, detail?: string): { icon: IconName; label: string; showDetail: boolean } {
  // App actions: "Gmail · Send email" instead of the tool's name.
  if (name === APP_ACTION_TOOL && detail && /^[A-Z0-9_,]+$/.test(detail)) {
    return { icon: "link", label: detail.split(",").map((s) => appActionLabel(s, lang)).join(" + "), showDetail: false };
  }
  // A program's calls: "web_fetch ×4 · weather ×2" in words.
  if (name === "run_steps" && detail) {
    return { icon: "code", label: detail.replace(/\w+(?= ×)/g, (n) => toolLabel(n, lang).label), showDetail: false };
  }
  const meta = TOOL_META[name];
  // Unknown tools: a plain word instead of a long technical name.
  if (!meta) return { icon: "sparkle", label: lang === "ar" ? "خطوة" : "Step", showDetail: false };
  return { icon: meta.icon, label: lang === "ar" ? meta.ar : meta.en, showDetail: !name.startsWith("COMPOSIO_") };
}
