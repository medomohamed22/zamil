/** Did the user ask for words on the picture? A picture, also for an ad or a post, is finished without them. */
const WORDS =
  /منيو|قائمة (طعام|أسعار|اسعار)|كارت(?!ون)|بطاق[ةه]|دعو[ةه]|بوستر|فلاير|يافط|لافت|شهاد[ةه]|غلاف|ثمبنيل|مكتوب|[اأ]كتب|تكتب|كتاب[ةه]|كلام|(?<!\p{L})(ال)?نص(?!\p{L})|عنوان|عبار[ةه]|جمل[ةه]|سلوجان|(عليها|عليه|فيها|فيه|تقول|بتقول)\s*:?\s*["«“]|\b(menus?|cards?|invitations?|posters?|flyers?|banners?|text|words?|saying|says|written|write|titles?|captions?|headlines?|slogans?|quotes?|thumbnails?|certificates?|lettering|covers?)\b/iu;
const NONE = /(من غير|بدون|بلا|مش عا[يو]ز|لا تكتب|ما ?تكتبش|متكتبش|شيل|احذف|امسح)\s*(أي|اي)?\s*(ال)?(كتاب[ةه]|كلام|نص|عبارات|حروف)|(لا تكتب|ما ?تكتبش|متكتبش)|\b(no|without|remove the|remove) (any )?(text|words|writing|letters)\b/iu;
const PICTURE = /(?<!\p{L})(ال|لل|بال)?(صور[ةه]?|رسم[ةه]?)(?!\p{L})|\b(images?|photos?|pictures?|pics?)\b/iu;
const DESIGN = /تصميم|صمم|اعلان|إعلان|\b(ad|design)\b/iu;

/** The design of a thing (a phone, a car, a shirt) is a picture of it, not a page with words. */
const THING = /(تصميم|صم[ّ]?م(ي|لي)?)\s+(لي\s+)?(شكل\s+)?(ل)?(ال)?(موبايل|تليفون|هاتف|عربي[ةه]|سيار[ةه]|تيشيرت|تي شيرت|قميص|كوتشي|حذاء|شنط[ةه]|كوباي[ةه]|كوب|مج|علب[ةه]|زجاج[ةه]|ساع[ةه]|غرف[ةه]|شق[ةه]|بيت|فيلا|مطبخ|كرسي|فستان|خاتم|لابتوب)(?!\p{L})|\bdesign (of )?(a|an|the) (new )?(phone|car|shirt|t-shirt|shoe|bag|mug|bottle|watch|room|house|kitchen|chair|dress|ring|laptop)\b/iu;

/** A post for an occasion, an offer or a date says nothing without its words. */
const OCCASION = /(بوست|ستوري|\b(post|story)\b)[^\n]*(افتتاح|خصم|عرض|تخفيض|سعر|يوم\s*[\d٠-٩]|\b(opening|sale|offer|discount|price)\b)/iu;

export const asksForWords = (text: string): boolean => !NONE.test(text) && WORDS.test(text);

/** A picture and nothing written on it. */
export const wantsPictureOnly = (text: string): boolean => NONE.test(text) || (PICTURE.test(text) && !asksForWords(text));

/** The picture alone isn't the finished work: words belong on it. */
export const needsWords = (text: string): boolean => asksForWords(text) || (!NONE.test(text) && !putsLogo(text) && !THING.test(text) && (DESIGN.test(text) || OCCASION.test(text)) && !PICTURE.test(text));

/** Closing words that announce a next step: then the work isn't finished. */
export const promisesMore = (text: string): boolean =>
  /[:：]\s*$/.test(text) || /(دلوقتي|دلوقت|الآن|الان|حالا|بعدها|بعد كد[هةا]|لسه|والخطوة (الجاية|التالية)|ثم)[^.!؟?\n]{0,20}(?<!\p{L})((ه|ح)?[بأنه][اأ]?(كتب|ضيف|حط|عمل|كمل|جهز|ركب|صمم)|س[أن]\p{L}{3,})|\b(now|next),? (I('| a)?m|I('| wi)?ll|let me)\b|\bI('ll| will) (now|then|next)\b/iu.test(text);

/** An image instruction that takes away or swaps words already on a picture. */
export const changesWords = (prompt: string): boolean =>
  /\b(change|replace|remove|erase|delete|swap|update|clean)\b.{0,80}\b(names?|texts?|words?|letters?|titles?|captions?|dates?|prices?|writing|script|lettering)\b/i.test(prompt) || /(غي[ّ]?ر|بد[ّ]?ل|شيل|احذف|امسح|عد[ّ]?ل).{0,60}(اسم|نص|كلم|تاريخ|سعر|حروف|عنوان|كتاب)/.test(prompt);

/** "With editing tools only", "don't generate": then no image model may touch the picture. */
export const forbidsDrawing = (text: string): boolean =>
  /(بدون|من غير|بلا|مش عا[يو]ز|لا|ما?ت|متعملش).{0,14}(توليد|تول[ّ]?د|ذكاء|رسم من (الاول|الأول|جديد))|(ب|بي? ?)?(استخدام )?[اأ]دوات (ال)?تعديل (بس|فقط)|(تعديل|عد[ّ]?ل).{0,30}(على|علي) (ال)?[اأ]صل|\b(without|no|don'?t|not) (ai|a\.i\.|generat\w*|regenerat\w*|redraw\w*)\b|\bediting tools only\b|\bonly (use )?edit(ing)? tools\b/iu.test(text);

/** Which part an image model drew, said by the app; a claim that the rest is unchanged goes when all of it is new. */
export function sayDrawn(reply: string, drawn: "part" | "all" | null): string {
  if (!drawn) return reply;
  // The follow-up suggestions stay the last line: the app reads them from there.
  const at = reply.search(/\s*<<\s*suggest/i);
  const text = at < 0 ? reply : reply.slice(0, at);
  const end = at < 0 ? "" : `\n\n${reply.slice(at).trim()}`;
  if (drawn === "part" && /ذكاء ال?[اإ]صطناعي|\bAI\b/i.test(text)) return reply;
  const ar = /[\u0600-\u06ff]/.test(text);
  if (drawn === "part") return `${text}\n\n_${ar ? "الجزء المضاف مرسوم بالذكاء الاصطناعي، وباقي الصورة هو الأصل بدقته الكاملة." : "The added part is drawn by AI; the rest is your original at its full size."}_${end}`;
  const clean = text.replace(/[،,;.]?\s*(?:و\s?)?(?:ال)?باقي[^\n.،]{0,50}(?:زي ما|كما ه|ما ?اتغير|لم يتغير|بدون تغيير|ثابت)[^\n.،]*/gu, "").replace(/[,;.]?\s*(?:and |while )?(?:everything else|the rest)[^\n.,]{0,40}(?:unchanged|the same|as it was|untouched|intact)[^\n.,]*/giu, "").trim();
  return `${clean}\n\n_${ar ? "الصورة كلها رُسمت من جديد بالذكاء الاصطناعي، فقد تختلف تفاصيل صغيرة عن الأصل." : "The whole picture was drawn anew by AI, so small details may differ from the original."}_${end}`;
}

/** A logo is wanted (not: put the finished logo on this poster). */
/** A finished logo goes onto a thing or a picture: nothing is designed anew, and no words are needed. */
export const putsLogo = (text: string): boolean =>
  (/(حط|ح[ّ]?طي|ضع|ضيف|أضف|اضف|رك[ّ]?ب|اطبع)(?!\p{L}*\s*(ال)?[اأ]?سم)[^\n]{0,40}(اللوجو|الشعار|لوجو|شعار)/u.test(text) && !/(اسم|كلم[ةه]|كتاب[ةه])[^\n]{0,25}(اللوجو|الشعار)/u.test(text)) ||
  /\b(put|place|add|print)\b[^\n]{0,20}\blogo\b/iu.test(text);

export const asksLogo = (text: string): boolean => /لوجو|لوغو|لوقو|شعار|\blogos?\b|\bbrand mark\b/iu.test(text) && !putsLogo(text);

/** "ولده بالـ Ai" means with artificial intelligence, not an Illustrator file. */
export const meansAi = (text: string): boolean =>
  /(ول[ّ]?د|توليد|اعمل|ارسم|صم[ّ]?م|انش[اأئ]|أنش[ئأ])[^\n]{0,25}(بي|ب|بال|بواسط[ةه]|عن طريق)\s?(ال)?\s?a\.?i\b/iu.test(text) && !/(ملف|صيغ[ةه]|file|illustrator|اليستريتور|psd|eps)/iu.test(text);

/** "Make me one like this": a new design in the style of a picture they sent. */
export const asksLike = (text: string): boolean =>
  /(اعمل|صم[ّ]?م|عايز|عاوز|محتاج|نفّ?ذ)[^\n]{0,40}((زي|مثل|شبه)\s*(ده|دي|دا|كده|كدا|التصميم)|زي(ه|ها)(?!\p{L})|(نفس|بنفس) (ال)?(ستايل|تصميم|شكل|روح))|\b(make|design|create)\b[^\n]{0,40}\b(like (this|it)|similar to|same style|in this style)\b/iu.test(text);

/** What editing tools do on the original pixels; the image model would draw the whole picture again. */
export const editingDoes = (prompt: string): boolean =>
  /\b(move|shift|slide|reposition|relocate|nudge|bring|place|put)\b.{0,160}\b(right|left|up|down|behind|front|forward|back|closer|away|side)\b|\b(remove|erase|delete|take away|get rid of|crop|rotate|straighten|flip|mirror|resize|enlarge|shrink|recolou?r|brighten|darken|blur|sharpen|cut ?out)\b|\b(change|make|turn|replace|swap)\b.{0,60}\b(colou?r|background|brighter|darker|larger|bigger|smaller|transparent)\b/i.test(prompt);

/** "[Your file](certificate.pdf)" leads nowhere (files come as cards): only its words stay. */
export const noFileLinks = (text: string): string => text.replace(/\[([^\]\n]{1,120})\]\((?!https?:|mailto:|tel:|#|\/)[^()\s]*(?:\.(?:pdf|psd|svg|png|jpe?g|zip|ai|eps|docx|xlsx|pptx)|(?:file|img|up|doc|web)_[a-z0-9]+)\)/giu, "$1");
