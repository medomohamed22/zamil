import { useEffect, useMemo, useState } from "react";
import { FlatList, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { router } from "expo-router";
import type { ProducedFile, ProducedImage } from "@/lib/agent/types";
import { useLang, useT } from "~/lib/i18n";
import { hasFile } from "~/lib/media";
import { FileCard } from "~/chat/Media";
import { useChats } from "~/store/chats";
import { Press } from "~/ui/Press";
import { Screen } from "~/ui/Screen";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";
import { track } from "~/lib/track";

/** Every image and file Zamil made, across chats. */
export default function Library() {
  useEffect(() => track("view_library"), []);
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const { width } = useWindowDimensions();
  const chats = useChats((s) => s.chats);
  const [tab, setTab] = useState<"images" | "files">("images");
  const { images, files } = useMemo(() => {
    const images: ProducedImage[] = [];
    const files: ProducedFile[] = [];
    for (const ch of chats) for (const m of ch.messages) {
      for (const i of m.images ?? []) if (i.url) images.push(i);
      for (const f of m.files ?? []) if (hasFile(f)) files.push(f);
    }
    return { images: images.reverse(), files: files.reverse() };
  }, [chats]);
  const cols = width >= 840 ? 5 : width >= 600 ? 4 : 3;
  const size = (Math.min(width, 900) - 32 - (cols - 1) * 6) / cols;
  return (
    <Screen title={t("library")} scroll={false}>
      <View style={{ flexDirection: "row", gap: 8, padding: 16, paddingBottom: 8 }}>
        {(["images", "files"] as const).map((k) => (
          <Press key={k} onPress={() => setTab(k)} style={{ paddingHorizontal: 16, height: 36, borderRadius: 999, justifyContent: "center", backgroundColor: tab === k ? c.invBg : c.surface2 }}>
            <Txt size={13.5} weight={600} color={tab === k ? c.invText : c.text}>
              {k === "images" ? (lang === "ar" ? `الصور (${images.length})` : `Images (${images.length})`) : lang === "ar" ? `الملفات (${files.length})` : `Files (${files.length})`}
            </Txt>
          </Press>
        ))}
      </View>
      {tab === "images" ? (
        <FlatList
          key={cols}
          data={images}
          numColumns={cols}
          keyExtractor={(i) => i.id}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 6, paddingBottom: 24 }}
          columnWrapperStyle={{ gap: 6 }}
          ListEmptyComponent={
            <Txt muted style={{ textAlign: "center", marginTop: 40 }}>
              {lang === "ar" ? "لا توجد صور بعد" : "No images yet"}
            </Txt>
          }
          renderItem={({ item }) => (
            <Press scaleTo={0.97} onPress={() => router.push({ pathname: "/viewer", params: { id: item.id } })}>
              <Image source={{ uri: item.url }} style={{ width: size, height: size, borderRadius: radius.md }} contentFit="cover" recyclingKey={item.id} transition={150} />
            </Press>
          )}
        />
      ) : (
        <FlatList
          data={files}
          keyExtractor={(f, i) => `${f.name}-${i}`}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, maxWidth: 720, width: "100%", alignSelf: "center" }}
          ListEmptyComponent={
            <Txt muted style={{ textAlign: "center", marginTop: 40 }}>
              {lang === "ar" ? "لا توجد ملفات بعد" : "No files yet"}
            </Txt>
          }
          renderItem={({ item }) => <FileCard file={item} />}
        />
      )}
    </Screen>
  );
}
