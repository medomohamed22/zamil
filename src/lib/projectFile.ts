/** A small code project made in a chat: several files, kept 30 days, previewed and zipped in the browser. */
export const PROJECT_MIME = "application/x-zamil-project";
export interface CodeProject {
  title: string;
  files: Record<string, string>;
}
export const codeProjectId = (f: { mime: string; spec?: string }): string | null => (f.mime === PROJECT_MIME ? (/"id":"(prj_[0-9a-f]{12})"/.exec(f.spec ?? "")?.[1] ?? null) : null);

/** The project's page with its own styles, scripts and pictures put inside, or null when it has none. */
export function previewPage(files: Record<string, string>): string | null {
  const main = Object.keys(files).find((p) => p === "index.html") ?? Object.keys(files).find((p) => /(^|\/)index\.html$/.test(p)) ?? Object.keys(files).find((p) => p.endsWith(".html"));
  if (!main) return null;
  const dir = main.includes("/") ? main.slice(0, main.lastIndexOf("/") + 1) : "";
  const at = (ref: string) => {
    if (/^(https?:|data:|\/\/|#)/.test(ref)) return undefined;
    const parts: string[] = [];
    for (const p of (ref.startsWith("/") ? ref.slice(1) : dir + ref).split(/[?#]/)[0].split("/")) {
      if (p === "..") parts.pop();
      else if (p && p !== ".") parts.push(p);
    }
    return files[parts.join("/")];
  };
  const safe = (js: string) => js.replace(/<\/script/gi, "<\\/script");
  return files[main]
    .replace(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi, (tag, ref: string) => (/stylesheet/i.test(tag) && at(ref) !== undefined ? `<style>${at(ref)}</style>` : tag))
    .replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a: string, ref: string, b: string) => (at(ref) !== undefined ? `<script${a}${b}>${safe(at(ref) as string)}</script>` : tag))
    .replace(/(<img\b[^>]*\bsrc=["'])([^"']+\.svg)(["'])/gi, (tag, a: string, ref: string, c: string) => (at(ref) !== undefined ? `${a}data:image/svg+xml,${encodeURIComponent(at(ref) as string)}${c}` : tag));
}
