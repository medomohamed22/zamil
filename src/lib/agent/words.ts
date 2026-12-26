/** Did the user ask for words on the picture? A picture, also for an ad or a post, is finished without them. */
const WORDS =
  /منيو|قائمة (طعام|أسعار|اسعار)|كارت(?!ون)|بطاق[ةه]|دعو[ةه]|بوستر|فلاير|يافط|لافت|شهاد[ةه]|غلاف|ثمبنيل|مكتوب|[اأ]كتب|تكتب|كتاب[ةه]|كلام|(?<!\p{L})(ال)?نص(?!\p{L})|عنوان|عبار[ةه]|جمل[ةه]|سلوجان|(عليها|عليه|فيها|فيه|تقول|بتقول)\s*:?\s*["«“]|\b(menus?|cards?|invitations?|posters?|flyers?|banners?|text|words?|saying|says|written|write|titles?|captions?|headlines?|slogans?|quotes?|thumbnails?|certificates?|lettering|covers?)\b/iu;
const NONE = /(من غير|بدون|بلا|مش عا[يو]ز|لا تكتب|ما ?تكتبش|متكتبش|شيل|احذف|امسح)\s*(أي|اي)?\s*(ال)?(كتاب[ةه]|كلام|نص|عبارات|حروف)|(لا تكتب|ما ?تكتبش|متكتبش)|\b(no|without|remove the|remove) (any )?(text|words|writing|letters)\b/iu;
const PICTURE = /(?<!\p{L})(ال|لل|بال)?(صور[ةه]?|رسم[ةه]?)(?!\p{L})|\b(images?|photos?|pictures?|pics?)\b/iu;
const DESIGN = /تصميم|صمم|اعلان|إعلان|\b(ad|design)\b/iu;

export const asksForWords = (text: string): boolean => !NONE.test(text) && WORDS.test(text);

/** A picture and nothing written on it. */
export const wantsPictureOnly = (text: string): boolean => NONE.test(text) || (PICTURE.test(text) && !asksForWords(text));

/** The picture alone isn't the finished work: words belong on it. */
export const needsWords = (text: string): boolean => asksForWords(text) || (!NONE.test(text) && DESIGN.test(text) && !PICTURE.test(text));
