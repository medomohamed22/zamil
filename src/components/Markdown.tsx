"use client";

import dynamic from "next/dynamic";
import React, { memo, useState } from "react";
import { t, textDir, type UILang } from "@/lib/i18n";
import { copyText } from "@/lib/client/chatUtils";
import { Icon } from "./icons";
import { INLINE_MATH, inlineMathTex, MathTex } from "./MathTex";

type Source = { title: string; url: string };

/**
 * Lightweight dependency-free Markdown renderer for agent replies.
 * Supports: ## / ### headings, **bold**, `inline code`, bullet lists (- or •),
 * numbered lists (1. ), fenced code blocks (```) with a copy button, tables,
 * paragraphs, and inline source citations [1] [2] linked to `sources`.
 * Builds React elements only — no dangerouslySetInnerHTML. The whole reply
 * takes one direction (textDir): an Arabic reply reads right to left even
 * when a line starts with an English word, and lists and tables follow it.
 */
/** [label](https://…) — the label is shown, never the long address. */
const MD_LINK = /\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/;
/** The same pattern without capture groups (for splitting text). */
const MD_LINK_SPLIT = /\[[^\]\n]{1,200}\]\(https?:\/\/[^\s)]+\)/;
/** A bare address in the text (trailing punctuation stays outside). */
const BARE_URL = /https?:\/\/[^\s<>()\[\]]*[^\s<>()\[\].,!?؟،:;"']/;

/** Short, readable form of a URL: host + a hint of the path. */
export function shortUrl(href: string): string {
  try {
    const u = new URL(href);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname.replace(/\/$/, "");
    return path && path !== "/" ? `${host}/…` : host;
  } catch {
    return href.length > 40 ? `${href.slice(0, 39)}…` : href;
  }
}

/** A link that never breaks the layout: label (or short address), opens in a new tab. */
function LinkOut({ href, label }: { href: string; label?: string }) {
  if (!/^https?:\/\//i.test(href)) return <>{label ?? href}</>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      title={href}
      className="inline-flex max-w-full items-baseline gap-1 rounded font-semibold underline decoration-black/30 underline-offset-[3px] transition hover:decoration-black dark:decoration-white/40 dark:hover:decoration-white"
    >
      <bdi className="min-w-0 break-words">{label ?? shortUrl(href)}</bdi>
      <Icon name="link" className="h-3 w-3 shrink-0 self-center opacity-60" />
    </a>
  );
}

function renderInline(
  text: string,
  keyPrefix: string,
  sources?: Source[],
): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  // Split on [links](url), bare URLs, **bold**, `code`, citation markers [n]
  // and inline math, keeping the delimiters.
  const parts = text.split(
    new RegExp(`(${MD_LINK_SPLIT.source}|${BARE_URL.source}|\\*\\*[^*]+\\*\\*|\`[^\`]+\`|\\[\\d+\\]|${INLINE_MATH.source.slice(1, -1)})`, "g"),
  );
  parts.forEach((part, i) => {
    const tex = part && (part[0] === "$" || part.startsWith("\\(")) ? inlineMathTex(part) : null;
    const md = part ? new RegExp(`^${MD_LINK.source}$`).exec(part) : null;
    if (md) {
      out.push(<LinkOut key={`${keyPrefix}-l${i}`} href={md[2]} label={md[1]} />);
    } else if (part && new RegExp(`^${BARE_URL.source}$`).test(part)) {
      out.push(<LinkOut key={`${keyPrefix}-u${i}`} href={part} />);
    } else if (tex !== null) {
      out.push(<MathTex key={`${keyPrefix}-m${i}`} tex={tex} />);
    } else if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      out.push(<strong key={`${keyPrefix}-b${i}`}>{part.slice(2, -2)}</strong>);
    } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      out.push(
        <code
          key={`${keyPrefix}-c${i}`}
          className="rounded bg-black px-1 py-0.5 text-[13px] text-white dark:bg-white dark:text-black"
        >
          {part.slice(1, -1)}
        </code>,
      );
    } else if (/^\[\d+\]$/.test(part) && sources && sources.length > 0) {
      const n = Number.parseInt(part.slice(1, -1), 10);
      const source = sources[n - 1];
      if (source && /^https?:\/\//i.test(source.url)) {
        out.push(
          <a
            key={`${keyPrefix}-s${i}`}
            href={source.url}
            target="_blank"
            rel="noreferrer"
            title={source.title}
            className="mx-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-black px-1 align-super text-[10px] font-bold leading-none text-white transition hover:bg-neutral-700 dark:bg-white dark:text-black dark:hover:bg-neutral-300"
          >
            {n}
          </a>,
        );
      } else {
        out.push(<React.Fragment key={`${keyPrefix}-t${i}`}>{part}</React.Fragment>);
      }
    } else if (part) {
      out.push(<React.Fragment key={`${keyPrefix}-t${i}`}>{part}</React.Fragment>);
    }
  });
  return out;
}

const Diagram = dynamic(() => import("./Diagram").then((m) => m.Diagram), { ssr: false });

function CodeBlock({ code, lang: codeLang, uiLang }: { code: string; lang: string; uiLang: UILang }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (await copyText(code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }
  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-black/10 bg-black text-neutral-100 dark:border-white/20">
      <div className="flex items-center justify-between gap-2 border-b border-white/15 px-3 py-1.5">
        <span className="truncate text-xs font-semibold text-neutral-400" dir="ltr">
          {codeLang || "code"}
        </span>
        <button
          type="button"
          onClick={copy}
          className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold text-neutral-300 transition hover:bg-white/10 hover:text-white"
        >
          <Icon name={copied ? "check" : "copy"} className="h-3.5 w-3.5" />
          {copied ? t(uiLang, "codeCopied") : t(uiLang, "copyCode")}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[13px] leading-relaxed">
        <code dir="ltr" className="whitespace-pre">
          {code}
        </code>
      </pre>
    </div>
  );
}

function parseTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim());
}

function isSeparatorRow(line: string): boolean {
  const cells = parseTableRow(line);
  if (!cells || cells.length === 0) return false;
  return cells.every((c) => /^:?-+:?$/.test(c));
}

/** Memoized: earlier messages aren't re-parsed while a reply streams or the user types. */
export const MarkdownText = memo(function MarkdownText({
  text,
  sources,
  lang,
  streaming,
}: {
  text: string;
  sources?: Source[];
  lang: UILang;
  streaming?: boolean;
}) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed === "") {
      i += 1;
      continue;
    }
    // Display math: $$ … $$ or \[ … \] (one or more lines).
    if (trimmed.startsWith("$$") || trimmed.startsWith("\\[")) {
      const close = trimmed.startsWith("$$") ? "$$" : "\\]";
      let body = trimmed.slice(2);
      if (body.trimEnd().endsWith(close) && body.trim().length >= close.length) {
        body = body.trimEnd().slice(0, -close.length);
        i += 1;
      } else {
        const acc = [body];
        i += 1;
        while (i < lines.length && !lines[i].trimEnd().endsWith(close)) {
          acc.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) acc.push(lines[i].trimEnd().slice(0, -close.length));
        i += 1;
        body = acc.join("\n");
      }
      if (body.trim()) blocks.push(<MathTex key={key} tex={body.trim()} display />);
      key += 1;
      continue;
    }
    // Fenced code block.
    if (trimmed.startsWith("```")) {
      const fenceLang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip the closing fence
      blocks.push(
        fenceLang === "mermaid" ? (
          <Diagram key={key} code={codeLines.join("\n")} lang={lang} fallback={<CodeBlock code={codeLines.join("\n")} lang={fenceLang} uiLang={lang} />} />
        ) : (
          <CodeBlock key={key} code={codeLines.join("\n")} lang={fenceLang} uiLang={lang} />
        ),
      );
      key += 1;
      continue;
    }
    // Table: header row + separator row + body rows.
    const headerCells = parseTableRow(trimmed);
    if (headerCells && i + 1 < lines.length && isSeparatorRow(lines[i + 1])) {
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length) {
        const row = parseTableRow(lines[i].trim());
        if (!row) break;
        rows.push(row);
        i += 1;
      }
      blocks.push(
        <div
          key={key}
          className="mt-2 overflow-x-auto rounded-xl border border-black/15 dark:border-white/20"
        >
          <table className="zamil-table w-full border-collapse text-sm">
            <thead>
              <tr>
                {headerCells.map((cell, j) => (
                  <th
                    key={j}
                   
                    className="border-b border-black/15 bg-neutral-100 px-3 py-2 text-start font-bold dark:border-white/20 dark:bg-neutral-900"
                  >
                    {renderInline(cell, `th${key}-${j}`, sources)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r} className="border-b border-black/10 last:border-b-0 dark:border-white/10">
                  {row.map((cell, j) => (
                    <td
                      key={j}
                     
                      className="px-3 py-2 align-top leading-relaxed"
                    >
                      {renderInline(cell, `td${key}-${r}-${j}`, sources)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      key += 1;
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      const content = renderInline(heading[2], `h${key}`, sources);
      blocks.push(
        level <= 2 ? (
          <p key={key} className="mt-2.5 text-sm font-bold leading-snug first:mt-0">
            {content}
          </p>
        ) : (
          <p key={key} className="mt-2 text-sm font-semibold leading-snug first:mt-0">
            {content}
          </p>
        ),
      );
      i += 1;
      key += 1;
      continue;
    }
    if (/^[-•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-•]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ul key={key} className="mt-1.5 list-disc space-y-1 ps-5">
          {items.map((item, j) => (
            <li key={j} className="text-sm leading-relaxed">
              {renderInline(item, `u${key}-${j}`, sources)}
            </li>
          ))}
        </ul>,
      );
      key += 1;
      continue;
    }
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push(
        <ol key={key} className="mt-1.5 list-decimal space-y-1 ps-5">
          {items.map((item, j) => (
            <li key={j} className="text-sm leading-relaxed">
              {renderInline(item, `o${key}-${j}`, sources)}
            </li>
          ))}
        </ol>
      );
      key += 1;
      continue;
    }
    blocks.push(
      <p key={key} className="mt-1.5 text-sm leading-relaxed first:mt-0">
        {renderInline(trimmed, `p${key}`, sources)}
      </p>,
    );
    i += 1;
    key += 1;
  }

  // While streaming, pin a blinking caret to the end of the last block.
  if (streaming && blocks.length > 0) {
    const last = blocks[blocks.length - 1];
    if (React.isValidElement(last)) {
      const caret = (
        <span
          key="caret"
          className="animate-zamil-caret ms-1 inline-block h-4 w-[2px] translate-y-[3px] bg-black dark:bg-white"
          aria-hidden="true"
        />
      );
      const children = React.Children.toArray(
        (last.props as { children?: React.ReactNode }).children,
      );
      blocks[blocks.length - 1] = React.cloneElement(last, {
        key: last.key,
        children: [...children, caret],
      } as Partial<unknown> as never);
    }
  }

  return (
    <div className="zamil-md" dir={textDir(text, lang)}>
      {blocks}
    </div>
  );
});

/** The Zamil avatar: a black circle with a white serif "Z" (Playfair Display,
 * same as the Zamil wordmark). Used for agent bubbles and the typing row. */
