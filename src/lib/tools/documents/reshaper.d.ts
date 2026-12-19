/** Local types for arabic-persian-reshaper (ships no declarations). */
declare module "arabic-persian-reshaper" {
  export const ArabicShaper: {
    /** Reshape logical Arabic text into contextual presentation forms. */
    convertArabic(text: string): string;
  };
  const reshaper: { ArabicShaper: typeof ArabicShaper };
  export default reshaper;
}
