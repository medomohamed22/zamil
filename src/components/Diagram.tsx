"use client";

import { useEffect, useId, useState } from "react";
import { saveFromApp } from "@/lib/client/download";
import { t, type UILang } from "@/lib/i18n";

/** A ```mermaid block as a picture. The library loads only when one appears; broken code stays code. */
export function Diagram({ code, lang, fallback }: { code: string; lang: UILang; fallback: React.ReactNode }) {
  const id = `m${useId().replace(/\W/g, "")}`;
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let alive = true;
    // Written word by word while streaming: draw once it rests.
    const timer = setTimeout(async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        const dark = document.documentElement.classList.contains("dark") || matchMedia("(prefers-color-scheme: dark)").matches;
        // A real font name: with "inherit" the text is measured in another font and lines overlap.
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "neutral", fontFamily: getComputedStyle(document.body).fontFamily, fontSize: 16, themeVariables: { fontSize: "16px" }, suppressErrorRendering: true });
        const r = await mermaid.render(id, code);
        if (alive) setSvg(r.svg);
      } catch {
        if (alive) setSvg("");
      }
    }, 350);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [code, id]);
  if (!svg) return fallback;
  return (
    <figure className="mt-2 rounded-xl border border-black/10 bg-white p-3 dark:border-white/15 dark:bg-neutral-950">
      {/* Made by mermaid in strict mode: labels are escaped, scripts and links removed. */}
      <div dir="ltr" className="overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      <button type="button" className="mt-2 min-h-9 rounded-full border border-black/15 px-4 text-xs font-semibold dark:border-white/20" onClick={() => void saveFromApp({ name: "diagram.svg", blob: async () => new Blob([svg], { type: "image/svg+xml" }), lang, kind: "file" })}>
        {t(lang, "download")}
      </button>
    </figure>
  );
}
