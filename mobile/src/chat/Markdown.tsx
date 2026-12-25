import { memo, type ReactNode, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import * as WebBrowser from "expo-web-browser";
import { isArabicText, textDir, useLang, useT } from "~/lib/i18n";
import { haptic } from "~/native/haptics";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { toast } from "~/ui/Toast";
import { chunks } from "./chunks";
import { StudioWeb } from "./StudioWeb";
import { fonts, radius, useColors } from "~/ui/theme";

type Source = { title: string; url: string };

/**
 * Markdown for replies, rendered with native text (same rules as the website:
 * one reading direction per message, wrapped long links, scrollable tables).
 * live: still being written, so its text can't be selected yet (selectable text is slow to redraw).
 */
export const Markdown = memo(function Markdown({ text, sources, size = 15.5, live = false }: { text: string; sources?: Source[]; size?: number; live?: boolean }) {
  const lang = useLang();
  // One direction for the whole message, decided by its beginning: it must not flip while the reply grows.
  const head = text.slice(0, 600);
  const dir = textDir(head, lang);
  const arabic = isArabicText(text.slice(0, 400)) || (lang === "ar" && !/[a-z]{3}/i.test(text.slice(0, 60)));
  const parts = useMemo(() => chunks(text), [text]);
  return (
    <View style={{ direction: dir, gap: 10 }}>
      {parts.map((p, i) => (
        <Chunk key={i} src={p} dir={dir} arabic={arabic} size={size} sources={sources} live={live} />
      ))}
    </View>
  );
});

/** One piece of a reply: drawn again only when its own text changes. */
const Chunk = memo(function Chunk({ src, dir, arabic, size, sources, live }: { src: string; dir: "rtl" | "ltr"; arabic: boolean; size: number; sources?: Source[]; live: boolean }) {
  const c = useColors();
  // "**bold" whose end hasn't arrived yet is already shown bold, without the stars.
  const made = blocks(live && !/^\s*```/.test(src) && (src.match(/\*\*/g)?.length ?? 0) % 2 === 1 ? (/\*\*\s*$/.test(src) ? src.replace(/\*\*\s*$/, "") : `${src}**`) : src, { c, dir, arabic, size, sources, live });
  return made.length === 1 ? made[0] : <View style={{ gap: 10 }}>{made}</View>;
});

interface Ctx {
  c: ReturnType<typeof useColors>;
  dir: "rtl" | "ltr";
  arabic: boolean;
  size: number;
  sources?: Source[];
  live: boolean;
}

function family(ctx: Ctx, weight: 400 | 500 | 600 | 700) {
  return (ctx.arabic ? fonts.arabic : fonts.latin)[weight];
}

function textStyle(ctx: Ctx, weight: 400 | 500 | 600 | 700 = 400, size = ctx.size) {
  return {
    fontFamily: family(ctx, weight),
    fontSize: size,
    lineHeight: Math.round(size * (ctx.arabic ? 1.95 : 1.6)),
    color: ctx.c.text,
    writingDirection: ctx.dir,
    // The whole reply is laid out in its own direction, where "left" is the start (see alignFor).
    textAlign: "left" as const,
  };
}

function blocks(src: string, ctx: Ctx): ReactNode[] {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const para: string[] = [];
  const flushPara = () => {
    if (!para.length) return;
    out.push(
      <Text key={key++} style={textStyle(ctx)} selectable={!ctx.live}>
        {inline(para.join("\n"), ctx, `p${key}`)}
      </Text>,
    );
    para.length = 0;
  };
  while (i < lines.length) {
    const line = lines[i];
    // Fenced code
    const fence = /^\s*```(\w+)?\s*$/.exec(line);
    if (fence) {
      flushPara();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      const closed = i < lines.length;
      i++;
      out.push(fence[1] === "mermaid" && closed && !ctx.live ? <StudioWeb key={key++} card={{ what: "diagram", code: body.join("\n") }} open /> : <CodeBlock key={key++} code={body.join("\n")} lang={fence[1]} ctx={ctx} />);
      continue;
    }
    // Math block $$ … $$ (shown as text)
    if (/^\s*\$\$/.test(line)) {
      flushPara();
      const body: string[] = [line.replace(/^\s*\$\$/, "")];
      i++;
      while (i < lines.length && !/\$\$\s*$/.test(body[body.length - 1])) body.push(lines[i++]);
      out.push(
        <Text key={key++} style={{ ...textStyle(ctx), fontFamily: fonts.mono, textAlign: "center" }} selectable={!ctx.live}>
          {body.join("\n").replace(/\$\$\s*$/, "").trim()}
        </Text>,
      );
      continue;
    }
    // Table
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flushPara();
      const rows: string[][] = [];
      rows.push(cells(line));
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(<Table key={key++} rows={rows} ctx={ctx} />);
      continue;
    }
    // Heading
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) {
      flushPara();
      const size = [0, 22, 19, 17, 16][h[1].length];
      out.push(
        <Text key={key++} style={{ ...textStyle(ctx, 700, size), marginTop: 4 }} selectable={!ctx.live} accessibilityRole="header">
          {inline(h[2], ctx, `h${key}`)}
        </Text>,
      );
      i++;
      continue;
    }
    // Rule
    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      flushPara();
      out.push(<View key={key++} style={{ height: 1, backgroundColor: ctx.c.border, marginVertical: 4 }} />);
      i++;
      continue;
    }
    // Quote
    if (/^\s*>/.test(line)) {
      flushPara();
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(
        <View key={key++} style={{ borderStartWidth: 3, borderColor: ctx.c.borderStrong, paddingStart: 12 }}>
          <Text style={{ ...textStyle(ctx), color: ctx.c.muted }} selectable={!ctx.live}>
            {inline(body.join("\n"), ctx, `q${key}`)}
          </Text>
        </View>,
      );
      continue;
    }
    // Lists
    const li = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      flushPara();
      const items: { depth: number; marker: string; text: string }[] = [];
      while (i < lines.length) {
        const m = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (m) {
          items.push({ depth: Math.min(2, Math.floor(m[1].length / 2)), marker: /\d/.test(m[2]) ? m[2].replace(")", ".") : "•", text: m[3] });
          i++;
        } else if (lines[i].trim() !== "" && /^\s{2,}/.test(lines[i]) && items.length) {
          items[items.length - 1].text += `\n${lines[i].trim()}`;
          i++;
        } else break;
      }
      out.push(
        <View key={key++} style={{ gap: 6 }}>
          {items.map((it, n) => (
            <View key={n} style={{ flexDirection: "row", gap: 8, paddingStart: it.depth * 18 }}>
              <Text style={{ ...textStyle(ctx, it.marker === "•" ? 700 : 600), minWidth: it.marker === "•" ? 10 : 22, textAlign: "center" }}>
                {it.marker}
              </Text>
              <Text style={{ ...textStyle(ctx), flex: 1 }} selectable={!ctx.live}>
                {inline(it.text, ctx, `l${key}-${n}`)}
              </Text>
            </View>
          ))}
        </View>,
      );
      continue;
    }
    if (line.trim() === "") {
      flushPara();
      i++;
      continue;
    }
    para.push(line);
    i++;
  }
  flushPara();
  return out;
}

function cells(row: string): string[] {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((x) => x.trim());
}

const INLINE = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/|mailto:)[^)\s]+\)|\[\d+\]|https?:\/\/[^\s<>()]+|\*[^*\s][^*]*\*|_[^_\s][^_]*_|\$[^$\n]+\$)/g;

function inline(s: string, ctx: Ctx, kp: string): ReactNode[] {
  const parts = s.split(INLINE).filter((p) => p !== "");
  return parts.map((p, i) => {
    const k = `${kp}-${i}`;
    if (/^\*\*.+\*\*$|^__.+__$/.test(p)) return <Text key={k} style={{ fontFamily: family(ctx, 700) }}>{inline(p.slice(2, -2), ctx, k)}</Text>;
    if (/^~~.+~~$/.test(p)) return <Text key={k} style={{ textDecorationLine: "line-through" }}>{p.slice(2, -2)}</Text>;
    if (/^`.+`$/.test(p))
      return (
        <Text key={k} style={{ fontFamily: fonts.mono, fontSize: ctx.size - 1.5, backgroundColor: ctx.c.codeBg }}>
          {` ${p.slice(1, -1)} `}
        </Text>
      );
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
    if (link) return <LinkText key={k} label={link[1]} url={link[2]} ctx={ctx} />;
    const cite = /^\[(\d+)\]$/.exec(p);
    if (cite) {
      const src = ctx.sources?.[Number(cite[1]) - 1];
      if (src && /^https?:\/\//i.test(src.url)) return <Cite key={k} n={cite[1]} url={src.url} ctx={ctx} />;
      return p;
    }
    if (/^https?:\/\//.test(p)) {
      const clean = p.replace(/[.,;:!?]+$/, "");
      return [<LinkText key={k} label={shortUrl(clean)} url={clean} ctx={ctx} />, p.slice(clean.length)];
    }
    if (/^\*[^*].*\*$|^_[^_].*_$/.test(p) && p.length > 2) return <Text key={k} style={{ fontStyle: "italic" }}>{p.slice(1, -1)}</Text>;
    if (/^\$[^$]+\$$/.test(p)) return <Text key={k} style={{ fontFamily: fonts.mono }}>{p.slice(1, -1)}</Text>;
    return p;
  });
}

function shortUrl(u: string): string {
  try {
    const url = new URL(u);
    const path = url.pathname.length > 18 ? `${url.pathname.slice(0, 16)}…` : url.pathname;
    return `${url.hostname.replace(/^www\./, "")}${path === "/" ? "" : path}`;
  } catch {
    return u.slice(0, 40);
  }
}

function open(url: string) {
  if (!/^(https?:|mailto:)/i.test(url)) return;
  haptic.tap();
  void WebBrowser.openBrowserAsync(url, { showTitle: true, enableBarCollapsing: true }).catch(() => {});
}

function LinkText({ label, url, ctx }: { label: string; url: string; ctx: Ctx }) {
  return (
    <Text onPress={() => open(url)} style={{ textDecorationLine: "underline", fontFamily: family(ctx, 500) }} accessibilityRole="link">
      {label}
    </Text>
  );
}

function Cite({ n, url, ctx }: { n: string; url: string; ctx: Ctx }) {
  return (
    <Text onPress={() => open(url)} style={{ fontSize: ctx.size - 5, fontFamily: family(ctx, 700), color: ctx.c.muted }} accessibilityRole="link">
      {` [${n}]`}
    </Text>
  );
}

function CodeBlock({ code, lang, ctx }: { code: string; lang?: string; ctx: Ctx }) {
  const t = useT();
  return (
    <View style={{ direction: "ltr", borderRadius: radius.lg, backgroundColor: ctx.c.codeBg, borderWidth: 1, borderColor: ctx.c.border, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1, borderColor: ctx.c.border }}>
        <Text style={{ fontFamily: fonts.latin[600], fontSize: 12, color: ctx.c.muted }}>{lang || "code"}</Text>
        <Press
          onPress={async () => {
            await Clipboard.setStringAsync(code);
            toast(t("copied"));
          }}
          accessibilityLabel={t("copy")}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, padding: 4 }}
        >
          <Icon name="copy" size={15} color={ctx.c.muted} />
        </Press>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 12 }}>
        <Text style={{ fontFamily: fonts.mono, fontSize: 13, lineHeight: 20, color: ctx.c.text }} selectable={!ctx.live}>
          {code}
        </Text>
      </ScrollView>
    </View>
  );
}

function Table({ rows, ctx }: { rows: string[][]; ctx: Ctx }) {
  const cols = Math.max(...rows.map((r) => r.length));
  // Columns share the width while they stay readable; wider tables scroll.
  const [room, setRoom] = useState(0);
  const share = (room - 2) / cols;
  const colW = share >= 100 ? share : 140;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ direction: ctx.dir }} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      <View style={{ borderWidth: 1, borderColor: ctx.c.border, borderRadius: radius.md, overflow: "hidden" }}>
        {rows.map((r, ri) => (
          <View key={ri} style={{ flexDirection: "row", backgroundColor: ri === 0 ? ctx.c.surface2 : ri % 2 ? ctx.c.bg : ctx.c.surface, borderTopWidth: ri ? 1 : 0, borderColor: ctx.c.border }}>
            {Array.from({ length: cols }, (_, ci) => (
              <View key={ci} style={{ width: colW, paddingHorizontal: 10, paddingVertical: 8, borderStartWidth: ci ? 1 : 0, borderColor: ctx.c.border }}>
                <Text style={{ ...textStyle(ctx, ri === 0 ? 700 : 400, ctx.size - 1.5) }} selectable={!ctx.live}>
                  {inline(r[ci] ?? "", ctx, `t${ri}-${ci}`)}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
