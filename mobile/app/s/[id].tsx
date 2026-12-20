import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { api } from "~/lib/api";
import { useLang } from "~/lib/i18n";
import { Markdown } from "~/chat/Markdown";
import { useAuth } from "~/store/auth";
import { Button } from "~/ui/Button";
import { Screen } from "~/ui/Screen";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

interface Shared {
  title: string;
  messages: { role: "user" | "agent"; text?: string; images?: { url: string }[] }[];
}

/** A shared chat link (zamil-two.vercel.app/s/…) opened in the app: read-only. */
export default function SharedChat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const lang = useLang();
  const signedIn = useAuth((s) => s.status === "signedIn");
  const [chat, setChat] = useState<Shared | null | undefined>(undefined);
  useEffect(() => {
    api<{ chat: Shared }>(`/api/share?id=${encodeURIComponent(id ?? "")}`).then(
      (d) => setChat(d.chat),
      () => setChat(null),
    );
  }, [id]);
  return (
    <Screen title={chat?.title || (lang === "ar" ? "محادثة مشاركة" : "Shared chat")} scroll={false}>
      {chat === undefined ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={c.text} />
      ) : chat === null ? (
        <Txt muted style={{ textAlign: "center", marginTop: 40 }}>
          {lang === "ar" ? "هذه المشاركة غير متاحة أو انتهت صلاحيتها." : "This shared chat isn't available or has expired."}
        </Txt>
      ) : (
        <FlatList
          data={chat.messages}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={{ padding: 16, gap: 14, maxWidth: 820, width: "100%", alignSelf: "center" }}
          renderItem={({ item }) =>
            item.role === "user" ? (
              <View style={{ alignSelf: "flex-end", maxWidth: "85%", backgroundColor: c.invBg, borderRadius: radius.xl, paddingHorizontal: 16, paddingVertical: 11 }}>
                <Txt color={c.invText}>{item.text ?? ""}</Txt>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {item.text ? <Markdown text={item.text} /> : null}
                {item.images?.map((im) => <Image key={im.url} source={{ uri: im.url }} style={{ width: "100%", aspectRatio: 1, borderRadius: radius.xl }} contentFit="cover" />)}
              </View>
            )
          }
          ListFooterComponent={
            <View style={{ marginTop: 20 }}>
              <Button label={signedIn ? (lang === "ar" ? "ابدأ محادثتك مع زميل" : "Start your own chat") : lang === "ar" ? "جرّب زميل" : "Try Zamil"} onPress={() => router.replace("/")} full />
            </View>
          }
        />
      )}
    </Screen>
  );
}
