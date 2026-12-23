/** Pages made in the chat run in a frame with no origin: their own code and nothing else. */
const LOCK = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1">`;
/** Tells the card about errors, so the user can have them fixed with one tap. */
const WATCH = `<script>(function(){var n=0;function s(m){if(n++<3)parent.postMessage({zamilApp:1,error:String(m).slice(0,300)},"*")}addEventListener("error",function(e){s(e.message+(e.lineno?" (line "+e.lineno+")":""))});addEventListener("unhandledrejection",function(e){s(e.reason&&e.reason.message||e.reason)})})()</script>`;

/** The lock comes before anything of the page's own, wherever its head is. */
export function lockedPage(html: string): string {
  const doc = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(html);
  return `<!doctype html>${LOCK}${WATCH}${doc ? html.slice(doc[0].length) : html}`;
}
