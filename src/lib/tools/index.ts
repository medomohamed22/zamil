/**
 * Tool registry. A small CORE set is always offered (small models choose
 * better from fewer tools, and the prompt stays short); specialised GROUPS
 * are switched on with load_tools or preloaded by a cheap keyword router.
 * The order of core tools never changes, and groups are only ever appended,
 * which keeps the prompt prefix cacheable.
 */

import type { ToolGroup } from "@/lib/agent/loop";
import { GROUP_GUIDES } from "@/lib/agent/prompt";
import type { Tool } from "@/lib/agent/types";
import { calculateTool } from "./calculate";
import { documentTools } from "./documents";
import { draftEmailTool } from "./draftEmail";
import { imageEditTools } from "./imageEdit";
import { editImageTool, generateImageTool } from "./images";
import { infoTools, piPriceTool } from "./info";
import { loadSkillTool } from "./loadSkill";
import { memoryForgetTool, memorySaveTool } from "./memory";
import { todoTool } from "./todo";
import { chartTool, datetimeTool, qrTool, thinkTool, unitsTool } from "./utility";
import { generateVideoTool } from "./video";

import { VIDEO_ENABLED } from "@/lib/features";

export { VIDEO_ENABLED };
import { webFetchTool } from "./webFetch";
import { webSearchTool } from "./webSearch";

export interface ToolOptions {
  webSearch: boolean;
  /** Memory tools are offered only when the user has memory turned on. */
  memory?: boolean;
  /** Image tools (off for the free trial). */
  images?: boolean;
}

export function buildTools(opts: ToolOptions): Tool[] {
  return [
    ...(opts.webSearch ? [webSearchTool, webFetchTool] : []),
    ...(opts.images === false ? [] : [generateImageTool]),
    draftEmailTool,
    calculateTool,
    datetimeTool,
    thinkTool,
    todoTool,
    loadSkillTool,
    ...(opts.memory ? [memorySaveTool, memoryForgetTool] : []),
  ];
}

export function buildToolGroups(): ToolGroup[] {
  return [
    {
      name: "files",
      description: "create real PDF, Word, Excel and PowerPoint files (covers, charts, pictures, totals), and change ones made here (edit_made_file)",
      tools: documentTools,
      guide: GROUP_GUIDES.files,
    },
    {
      name: "image_editing",
      description:
        "change a picture that exists: its words, colours and layout exactly and free (edit_design), what it shows (edit_image); Arabic/English text on images with real fonts, shapes, logos/overlays, crop/resize to social sizes, colors, collages, layered designs (posters, posts, ads), view_image to check results",
      tools: [editImageTool, ...imageEditTools],
      guide: GROUP_GUIDES.image_editing,
    },
    {
      name: "live_info",
      description: "real data without web search: live Pi (π) price and conversions, weather forecast, currency exchange rates, Wikipedia summaries, latest news headlines, prayer times + Hijri date",
      tools: [piPriceTool, ...infoTools],
    },
    {
      name: "extras",
      description: "charts as images (bar/line/pie), QR codes, exact unit conversion (length, weight, area incl. feddan, temperature…)",
      tools: [chartTool, qrTool, unitsTool],
    },
    ...(VIDEO_ENABLED
      ? [{ name: "video", description: "generate short video clips (slow, costly; only when asked for a video)", tools: [generateVideoTool] }]
      : []),
  ];
}

const ROUTES: { group: string; re: RegExp }[] = [
  {
    group: "files",
    re: /\bpdf\b|ملف|وورد|\bword\b|docx|اكسل|إكسل|excel|xlsx|شيت|باوربوينت|بوربوينت|بوور ?بوينت|عرض تقديمي|شرائح|شريحة|pptx|powerpoint|presentation|slides|spreadsheet|سيرة ذاتية|\bcv\b|تقرير|\breport (in|as) (pdf|word)/u,
  },
  {
    group: "image_editing",
    re: /(اكتب|حط|ضيف|أضف|اضف).{0,20}(على|ع)\s*(الصور|صور)|بوستر|بوست|تصميم|صمم|منيو|بطاقة دعوة|كارت|اعلان|إعلان|لوجو|شعار|غلاف|ثمبنيل|كولاج|(?<!\p{L})(قص|كبر|صغر)(ها|ه|ي|لي)?(?!\p{L})|مقاس|ستوري|خلفية|سطوع|تباين|أبيض وأسود|عدل الصورة|عدّل الصورة|poster|design|banner|flyer|thumbnail|caption|logo|overlay|crop|resize|collage|watermark|text on|add text|edit (the|this) (image|photo|picture)/u,
  },
  {
    group: "live_info",
    re: /\bpi\b|π|باي ?نتورك|عمل(ة|ات) باي|سعر باي|\bkyc\b|ماين ?نت|mainnet|طقس|الجو |الجو$|درجة الحرارة|حرارة|أمطار|مطر|weather|temperature|forecast|عملة|عملات|سعر (الدولار|اليورو|الريال|الدرهم|الجنيه|الصرف)|دولار|يورو|ريال|درهم|currency|exchange rate|\b(usd|eur|egp|sar|aed)\b|ويكيبيديا|wikipedia|من هو|من هي|who (is|was)|أخبار|اخبار|news|headlines|صلاة|الصلاة|مواقيت|أذان|اذان|الفجر|المغرب|العشاء|prayer|salah|adhan/u,
  },
  {
    group: "extras",
    re: /رسم بياني|رسمة بيانية|مخطط|\bchart\b|\b(bar|line|pie) graph\b|\bplot (a|the|this|it)\b|\bqr\b|كيو ?ار|باركود|حوّل|حول .{0,20}(إلى|الى|لـ)|كم (متر|كيلو|ميل|فدان|قدم|رطل|جالون)|فدان|(?<!\p{L})(ميل|أميال|اميال)(?!\p{L})|رطل|فهرنهايت|convert .{0,20} to|\bunits?\b/u,
  },
  {
    group: "studio",
    re: /فيديو|فديو|ريل|موشن|انترو|إنترو|أنيميشن|انيميشن|متحرك|مونتاج|لوجو|شعار|بوستر|ترجمة على|تلاتي الابعاد|ثلاثي الأبعاد|ملف صوت|\bmp[34]\b|\bgif\b|motion|\bintro\b|animat|\bvideo|\bclip\b|\breels?\b|\b3d\b|logo|poster|montage|\btrim\b|subtitle/iu,
  },
  ...(VIDEO_ENABLED ? [{ group: "video", re: /فيديو|ريل|انيميشن|أنيميشن|video|clip|reel|animation/ }] : []),
  {
    group: "automation",
    re: /[ذف]ك[ّ]?ر(ني|يني)|نب[ّ]?هني|صح[ّ]?يني|كل (يوم|صباح|اسبوع|أسبوع|ليلة|جمعة|سبت|احد|أحد|اثنين|تلات|ثلاثاء|اربع|أربعاء|خميس)|يوميا|يوميًا|جدول(ي|ل|ها|ه)|مواعيد زميل|في الخلفية|تذكير|remind|every (day|morning|evening|week|night|mon|tue|wed|thu|fri|sat|sun)|\bdaily\b|schedule (a|this|it)|in the background|احفظ (الطريقة|الاسلوب|الأسلوب|دي ك|ده ك)|مهارة جديدة|save (this )?as a skill/,
  },
  {
    group: "mini_apps",
    re: /لعبة|حاسبة|آلة حاسبة|تطبيق صغير|صفحة (ويب|تفاعلية|html)|اعمل(ي|لي)? (موقع|صفحة|تطبيق)|كويز|\bhtml\b|\bgame\b|calculator|web ?page|landing page|interactive|\bquiz\b|mini app/,
  },
  { group: "computer", re: /فولدر|المجلد|مجلد|ملفاتي|الكمبيوتر|كمبيوتري|الجهاز|التنزيلات|رتب|مكرر|\bfolder\b|\bmy (files|computer|pc)\b|downloads|duplicates?|rename|organi[sz]e/iu },
  { group: "code_projects", re: /مشروع (كود|برمج|موقع|ويب)|(اعمل|ابني|اكتب|برمج)(ي|لي|يلي)? .{0,20}(موقع|بوت|سكربت|سكريبت|تطبيق|برنامج|كود)|\b(website|web ?site|landing page|codebase|react|node\.?js|telegram bot|discord bot|script)\b/iu },
  { group: "records", re: /(?<!\p{L})(سج[ّ]?ل|دو[ّ]?ن)(ي|لي|ها|ه|هم|يلي)?(?!\p{L})|صرفت|مصروف|مصاريف|وزني|في (ال)?سجل|\blog (my|this|today)|\btrack my|مساحتي|محفوظ عندك|عندي (ايه|إيه) محفوظ|my space|\bi spent\b|\bexpenses?\b/iu },
  {
    group: "edit_files",
    re: /(عد[ّ]?ل|غي[ّ]?ر|صح[ّ]?ح|املا|املأ|املى|ادمج|دمج|قس[ّ]?م|احذف|امسح|شيل|ضيف|أضف|اضف|رت[ّ]?ب|وق[ّ]?ع).{0,40}(ملف|pdf|وورد|word|اكسل|إكسل|excel|شيت|صفح|نموذج|استمار|فورم|عقد|العرض|مستند)|\b(edit|change|fix|fill|merge|combine|split|rotate|sign|remove|delete)\b.{0,40}\b(file|files|pdfs?|word|excel|sheet|pages?|form|document|contract|slides)\b/iu,
  },
  { group: "study", re: /بطاقات|فلاش ?كارد|flash ?cards?|راجعني|راجع معايا|راجعلي/i },
  { group: "places", re: /أقرب|اقرب|قريب(ة|ه)? مني|المسافة|المسافه|📍|\bnearest\b|\bnear me\b|\bnearby\b|\bhow far\b|\bdistance (from|between|to)\b/iu },
  { group: "workshop", re: /\[Design file "|هوي[ةه]|موك ?[اأ]ب|\bmock ?-?ups?\b|(على|علي) (كوب|كوباي[ةه]|مج|تيشيرت|تي شيرت|شنط[ةه]|واجه[ةه]|يافط[ةه])|(زي|مثل|شبه|نفس) (ده|دي|دا|كده|الستايل|التصميم)|زي(ه|ها)(?!\p{L})|(like|similar to) this|same style|علام[ةه] مائي[ةه]|watermark|كل الصور|صور المنتج|منتج|\bproduct (photo|ad)\b|لوجو|لوغو|لوقو|شعار|\blogos?\b|\bbrand (mark|identity)\b|هوي[ةه] بصري[ةه]|شهاد[ةه]|للطباع[ةه]|طباعة|مطبع[ةه]|(كارت|كرت|بطاق[ةه]) (شخصي|عمل|أعمال|اعمال)|بزن[يس]+ كار[دت]|بوستر|ملصق|فلاير|فاتور[ةه]|(بوست|منشور) (إعلان|اعلان|انست|إنست|فيس|سوشيال)|\b(instagram|facebook|social( media)?) post\b|دعو[ةه] (فرح|زفاف|خطوب[ةه]|عيد|حفل|افتتاح)|\binvitations?\b|(صم[ّ]?م|تصميم).{0,30}(كارت|إعلان|اعلان|منشور|بوست|شعار|دعو[ةه]|غلاف|منيو)|\bcmyk\b|\bbleed\b|\bbusiness cards?\b|\bposters?\b|\bflyers?\b|\binvoice\b|\b(psd|eps|svg)\b|فيكتور|[إا]ل[يا]ستريتور|فوتوشوب|(ملف|ملفات) (التصميم|مفتوح)|قالب|تمبل[ي]?ت|فك (ال)?ضغط|\bcertificate\b|\bprint[- ]?ready\b|\bfor print(ing)?\b|\bvector\b|illustrator|photoshop|\btemplate\b|\.(ai|eps|svg|psd|zip)\b|\b(ai|eps|svg|psd) file\b|\bunzip\b/iu },
  { group: "sites", re: /\bmcp\b|[اأ]?رب[ّ]?ط(ني|لي|ه|ها)? .{0,30}(موقع|حساب|خدمة|خدمه|بـ|ب )|(وص[ّ]?ل|اوصل).{0,20}(موقع|خدمة)|\bconnect (my |to |the )?.{0,20}(account|site|server|service)\b|magnific/iu },
  { group: "research", re: /بحث (عميق|شامل|معمق)|ابحث بعمق|دراسة سوق|deep research|in-depth research|market research/ },
  {
    group: "code",
    re: /شغل الكود|نفذ الكود|نفّذ|بايثون|python|javascript|جافاسكريبت|run (this |the )?code|execute|احسب.{0,30}(إحصاء|انحراف|متوسط|ارتباط|احتمال)|statistic|regression|simulate|محاكاة|حلل البيانات|حلل (ال)?(ملف|شيت|جدول|اكسل|إكسل)|analy[sz]e (the |this )?(data|csv)|csv/,
  },
];

/** Cheap keyword router (no model call): preload the groups a request clearly needs. */
export function routeGroups(text: string, hasImages: boolean): string[] {
  const t = typedText(text).toLowerCase();
  const groups = ROUTES.filter((r) => r.re.test(t)).map((r) => r.group);
  if (hasImages && !groups.includes("image_editing") && /(عدل|عدّل|تعديل|غير|غيّر|تغيير|بدل|بدّل|اكتب|الكلام|الكتاب[ةه]|النص|حط|ضيف|زود|شيل|احذف|امسح|صلح|صحح|رجع|كبر|صغر|لون|مكان|خلي|خلّي|edit|change|fix|replace|remove|add|undo|put|write|text|colou?r|bigger|smaller|make it)/.test(t)) {
    groups.push("image_editing");
  }
  // Changing a photo is done on its own pixels, in the workshop.
  if (hasImages && !groups.includes("workshop") && /(حر[ّ]?ك|انقل|قر[ّ]?ب|بع[ّ]?د|ور[اه]|خلف|قدام|شيل|احذف|امسح|كب[ّ]?ر|صغ[ّ]?ر|قص|لو[ّ]?ن|لون|فت[ّ]?ح|غم[ّ]?ق|اقلب|لف|عد[ّ]?ل|تعديل|غي[ّ]?ر|بد[ّ]?ل|حط|ضيف|زود|move|remove|behind|crop|background|colou?r|bright|dark|blur|rotate|bigger|smaller|edit|change|cut|put|add|replace)/iu.test(t)) {
    groups.push("workshop");
  }
  // Words on a picture: the workshop swaps them exactly, so nothing gets redrawn.
  if (hasImages && !groups.includes("workshop") && /(عدل|عدّل|غير|غيّر|بدل|بدّل|شيل|احذف|امسح|صلح|صحح|خلي|خلّي|اكتب|edit|change|fix|replace|remove).{0,60}(اسم|كلم|نص|سطر|سطور|حرف|حروف|تاريخ|سعر|رقم|عنوان|مكتوب|name|word|text|line|letter|date|price|number|title)/.test(t)) {
    groups.push("workshop");
  }
  return groups;
}

export type Difficulty = "easy" | "medium" | "hard";

/**
 * How hard a request is, from the text alone (no model call):
 *  - hard: long documents/requests, proofs, full plans, debugging, deep analysis
 *  - medium: math, code, comparisons, multi-step "how to", attachments
 *  - easy: everything else (greetings, quick facts, short writing)
 * Used to pick the reasoning effort.
 */
/** Words of really hard work: proofs, architecture, feasibility studies, detailed analysis. */
const HARD_WORDS = /حلل بالتفصيل|تحليل مفصل|برنامج كامل|خطة عمل|دراسة جدوى|business plan|feasibility|\bproof\b|\bprove\b|اثبت|أثبت|\bdebug|refactor|architecture|بالتفصيل الممل|in depth|step[- ]by[- ]step plan/;

/** The user asks in so many words for real analysis. */
const asksDepth = (text: string) => /(حلل|حللي|فكر|فكّر|ادرس|قارن|راجع).{0,60}(بعمق|بالارقام|بالأرقام|بالتفصيل الممل)|think (hard|deeply)|in-depth analysis/i.test(typedText(text));

export function assessDifficulty(raw: string, opts: { docChars?: number; images?: number } = {}): Difficulty {
  // Judge what the user typed, not the attached documents (opts.docChars covers those).
  const text = typedText(raw);
  const t = text.toLowerCase();
  const docChars = opts.docChars ?? 0;
  if (
    docChars > 60_000 ||
    text.length > 2_500 ||
    HARD_WORDS.test(t) ||
    asksDepth(text)
  ) {
    return "hard";
  }
  if (
    docChars > 0 ||
    (opts.images ?? 0) > 0 ||
    text.length > 600 ||
    /```|\bcode\b|كود|برمج|معادلة|equation|calculate|احسب|حل المسألة|solve|قارن|compare|الفرق بين|difference between|خطوات|steps|اشرح|explain|why|ليه|لماذا|كيف|how (do|to|can)|translate|ترجم|summar|لخص|تلخيص/.test(t)
  ) {
    return "medium";
  }
  return "easy";
}

/** Reasoning effort of the everyday model: normal, or medium when the request is harder. */
export function effortFor(d: Difficulty): "low" | "medium" {
  return d === "easy" ? "low" : "medium";
}

/** The user's own words: attached document bodies removed. */
export function typedText(text: string): string {
  return text.replace(/<document[\s\S]*?<\/document>/g, " ").trim();
}
