import { useState } from "react";
import { Share, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import type { ProducedFile, ProducedImage } from "@/lib/agent/types";
import { sizeText } from "@/lib/client/chatUtils";
import { earlierFiles } from "@/lib/versions";
import { useShallow } from "zustand/react/shallow";
import { useChats } from "~/store/chats";
import { miniAppId } from "@/lib/miniAppId";
import { SPACE_TEXT } from "@/lib/spaceText";
import { api, ApiError } from "~/lib/api";
import { useLang, useT } from "~/lib/i18n";
import { hasFile } from "~/lib/media";
import { openFile, saveFile, shareFile } from "~/native/files";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { toast } from "~/ui/Toast";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

/** Generated images: tap to open the viewer (zoom, save, share). */
export function ImageGrid({ images }: { images: ProducedImage[] }) {
  const { width } = useWindowDimensions();
  const max = Math.min(width - 40, 560);
  const one = images.length === 1;
  const w = one ? max : (max - 8) / 2;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
      {images.map((img) => {
        const ratio = img.width && img.height ? img.width / img.height : 1;
        return (
          <Press
            key={img.id}
            scaleTo={0.98}
            onPress={() => router.push({ pathname: "/viewer", params: { id: img.id } })}
            accessibilityRole="imagebutton"
            accessibilityLabel={img.prompt}
          >
            <Image
              source={{ uri: img.url }}
              style={{ width: w, height: one ? Math.min(w / ratio, 520) : w, borderRadius: radius.xl }}
              contentFit="cover"
              transition={600}
              recyclingKey={img.id}
            />
          </Press>
        );
      })}
    </View>
  );
}

const KIND: Record<string, string> = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
  "text/csv": "CSV",
  "text/html": "HTML",
};

const NONE: ProducedFile[] = [];

/** A file Zamil made: open in the phone's app, save to a folder, or share. */
export function FileCard({ file }: { file: ProducedFile }) {
  const c = useColors();
  const t = useT();
  const kind = KIND[file.mime] ?? file.name.split(".").pop()?.toUpperCase() ?? "FILE";
  const gone = !hasFile(file);
  const lang = useLang();
  const s = SPACE_TEXT[lang];
  const app = miniAppId(file);
  const [busy, setBusy] = useState(false);
  const earlier = useChats(useShallow((st) => (file.from ? earlierFiles(st.chats.find((x) => x.id === st.activeId)?.messages ?? [], file) : NONE)));
  /** A page made in the chat gets a public link (checked on the server first). */
  const publish = async () => {
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>("/api/space", { do: "publish", id: app, title: file.name.replace(/\.html$/, "") }, { timeoutMs: 60_000 });
      await Share.share({ message: url });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      toast(code === "limit" ? s.paid : code === "refused" || code === "gone" ? s.refused : s.err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, padding: 12, marginTop: 8, gap: 10, backgroundColor: c.bg }}>
      <Press onPress={() => !gone && void openFile(file)} scaleTo={0.98} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
          <Icon name="file" size={20} color={c.invText} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight={600} size={14.5} numberOfLines={1}>
            {file.name}
          </Txt>
          <Txt size={12.5} muted>
            {kind} · {sizeText(file.size)}
          </Txt>
        </View>
      </Press>
      {file.outline?.length ? (
        <Txt size={12.5} muted numberOfLines={2}>
          {file.outline.slice(0, 4).join(" · ")}
        </Txt>
      ) : null}
      {app ? (
        <Press onPress={() => void publish()} disabled={busy} style={{ minHeight: 42, borderRadius: 999, backgroundColor: c.invBg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, opacity: busy ? 0.6 : 1 }}>
          <Icon name="globe" size={16} color={c.invText} />
          <Txt size={13.5} weight={600} color={c.invText}>
            {busy ? s.publishing : s.publish}
          </Txt>
        </Press>
      ) : null}
      {!gone && (
        <View style={{ flexDirection: "row", gap: 8 }}>
          {[
            { icon: "eye" as const, label: t("openFile"), run: () => void openFile(file) },
            { icon: "download" as const, label: t("save"), run: () => void saveFile(file) },
            { icon: "share" as const, label: t("share"), run: () => void shareFile(file) },
          ].map((b) => (
            <Press
              key={b.icon}
              onPress={b.run}
              style={{ flex: 1, minHeight: 38, borderRadius: 999, borderWidth: 1, borderColor: c.borderStrong, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}
            >
              <Icon name={b.icon} size={15} color={c.text} />
              <Txt size={13} weight={600}>
                {b.label}
              </Txt>
            </Press>
          ))}
        </View>
      )}
      {earlier.filter(hasFile).map((f, i) => (
        <Press key={`${f.id ?? f.name}-${i}`} onPress={() => void openFile(f)} style={{ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="clock" size={14} color={c.muted} />
          <Txt size={12.5} muted style={{ flexShrink: 1 }} numberOfLines={1}>{`${lang === "ar" ? "نسخة سابقة" : "Earlier version"} ${earlier.length - i}`}</Txt>
        </Press>
      ))}
    </View>
  );
}
