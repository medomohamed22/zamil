import { useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { router } from "expo-router";
import { create } from "zustand";
import type { ProducedFile } from "@/lib/agent/types";
import { miniAppId } from "@/lib/miniAppId";
import { codeProjectId } from "@/lib/projectFile";
import { studioId } from "@/lib/studioFile";
import { api } from "~/lib/api";
import { useLang } from "~/lib/i18n";
import { EmbedView, mediaList, takePiece, useCardHeight, type PageMessage } from "~/native/studio";
import { useUi } from "~/store/ui";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

export type Shown = { what: "studio" | "project" | "app"; file: ProducedFile } | { what: "diagram"; code: string };
export const kindOf = (f: ProducedFile): "studio" | "project" | "app" | null => (studioId(f) ? "studio" : codeProjectId(f) ? "project" : miniAppId(f) ? "app" : null);
/** The card opened full screen (app/studio.tsx). */
export const useFullCard = create<{ card: Shown | null }>(() => ({ card: null }));

const toBase64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
/** The page has no account: what it shows is fetched here. */
async function filled(card: Shown): Promise<Shown> {
  if (card.what === "diagram" || card.file.base64) return card;
  const f = card.file;
  const r = await api<{ job?: object; project?: object; html?: string }>("/api/tasks", card.what === "studio" ? { action: "studio", id: studioId(f) } : card.what === "project" ? { action: "code_project", id: codeProjectId(f) } : { action: "mini_app", id: miniAppId(f) });
  const body = r.html ?? (r.job || r.project ? JSON.stringify(r.job ?? r.project) : "");
  return body ? { ...card, file: { ...f, base64: toBase64(body) } } : card;
}

/** A scene, video edit, code project, live page or diagram, drawn by the website's own card. */
export function StudioWeb({ card, open = false, full = false }: { card: Shown; open?: boolean; full?: boolean }) {
  const c = useColors();
  const lang = useLang();
  const [on, setOn] = useState(open || full);
  const [shown, setShown] = useState(false);
  const [height, setHeight] = useCardHeight(card.what === "diagram" ? 160 : 420);
  const loading = useRef(false);
  const title = card.what === "diagram" ? "" : card.file.name.replace(/\.(studio|project|html)$/, "");

  if (!on) {
    // Older cards wait for a tap: each open one is a whole web page.
    return (
      <Press onPress={() => setOn(true)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, padding: 12, marginTop: 8 }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
          <Icon name={card.what === "project" || card.what === "app" ? "code" : "video"} size={20} color={c.invText} />
        </View>
        <Txt weight={600} size={14.5} numberOfLines={1} style={{ flex: 1 }}>
          {title || (lang === "ar" ? "عرض المخطط" : "Show the diagram")}
        </Txt>
        <Txt size={13} weight={600} muted>
          {lang === "ar" ? "عرض" : "Show"}
        </Txt>
      </Press>
    );
  }
  const onMessage = (m: PageMessage) => {
    if (m.op === "height") {
      setShown(true);
      if (!full) setHeight(Number(m.h));
    } else if (m.op === "save") takePiece(m);
    else if (m.op === "full") {
      if (m.full) {
        useFullCard.setState({ card });
        router.push("/studio");
      } else router.back();
    } else if (m.op === "fix") {
      if (full) router.back();
      useUi.getState().requestPrefill(`${lang === "ar" ? "أصلح هذا الخطأ" : "Fix this error"}: ${String(m.error).slice(0, 300)}`);
    }
  };
  return (
    <View style={full ? { flex: 1 } : { height, marginTop: 8, borderRadius: radius.lg, overflow: "hidden" }}>
      <EmbedView
        style={{ flex: 1 }}
        onGone={() => {
          loading.current = false;
          setShown(false);
          if (full) router.back();
          else setOn(false);
        }}
        onMessage={onMessage}
        onReady={(send) => {
          if (loading.current) return;
          loading.current = true;
          void filled(card)
            .catch(() => card)
            .then((x) => {
              send({ op: "show", id: 0, what: x.what, ...(x.what === "diagram" ? { code: x.code } : { file: x.file }), lang, dark: c.dark, full, media: mediaList() });
              if (full) setShown(true);
            });
        }}
      />
      {!shown && (
        <View pointerEvents="none" style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border, borderRadius: radius.lg }}>
          <ActivityIndicator color={c.muted} />
        </View>
      )}
    </View>
  );
}
