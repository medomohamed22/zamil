import { useEffect, useState } from "react";
import { Share, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming, interpolate } from "react-native-reanimated";
import type { ProducedFile, ProducedImage } from "@/lib/agent/types";
import { sizeText } from "@/lib/client/chatUtils";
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
              transition={250}
              recyclingKey={img.id}
            />
          </Press>
        );
      })}
    </View>
  );
}

/** Placeholder while an image is being made: a soft moving shimmer (like the website's aurora). */
export function PendingImage({ width: w0, height: h0 }: { width: number; height: number }) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const w = Math.min(width - 40, 420);
  const h = Math.min(w * (h0 / Math.max(1, w0)), 420);
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withRepeat(withTiming(1, { duration: 1600 }), -1, true);
  }, [p]);
  const shimmer = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0, 1], [0.35, 0.85]), transform: [{ scale: interpolate(p.value, [0, 1], [0.98, 1.02]) }] }));
  return (
    <View style={{ width: w, height: h, borderRadius: radius.xl, backgroundColor: c.surface2, overflow: "hidden", marginTop: 6, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={[{ position: "absolute", width: w * 0.9, height: h * 0.9, borderRadius: w, backgroundColor: c.dark ? "#262626" : "#e5e5e5" }, shimmer]} />
      <Icon name="sparkle" size={26} color={c.muted} />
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
    </View>
  );
}
