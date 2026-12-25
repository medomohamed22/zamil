/** Remove what identifies a person before a reported message is stored: mails, links' details, long numbers, names said outright. */
export function redact(text: string): string {
  return text
    .replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, "[…]")
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, "[email]")
    .replace(/\bhttps?:\/\/([^\s/?#<>"')\]]+)[^\s<>"')\]]*/gi, (_m, host: string) => `https://${host.replace(/^.*@/, "")}/…`)
    .replace(/(?<![\p{L}\p{N}])@[A-Za-z0-9_.]{3,}/gu, "[@…]")
    // IBANs, then phones, cards and ID numbers. "1,250,000" is an amount and stays.
    .replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g, "[number]")
    .replace(/(?<![\d٠-٩.,])\+?[\d٠-٩](?:[ \-()]{0,2}[\d٠-٩]){7,}(?![\d٠-٩])/g, "[number]")
    .replace(/((?:^|[\s،,.])(?:انا |أنا )?(?:اسمي|إسمي|اسمى)\s*(?:هو\s+)?:?\s*)\p{L}+(?:\s+\p{L}+)?/gu, "$1[…]")
    .replace(/(\b(?:my name is|i am called)\s+)[\p{L}'-]+(?:\s+\p{Lu}[\p{L}'-]+)?/giu, "$1[…]");
}
