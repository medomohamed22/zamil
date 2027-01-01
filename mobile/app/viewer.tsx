import { useMemo, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { uid } from "@/lib/client/chatState";
import { versionsOf, type Version } from "@/lib/versions";
import { useLang, useT } from "~/lib/i18n";
import { saveImage, shareImage } from "~/native/files";
import { useChats } from "~/store/chats";
import { useUi } from "~/store/ui";
import { IconButton } from "~/ui/Button";
import { Txt } from "~/ui/Txt";

/** Full-screen image: pinch / double-tap to zoom, swipe down to close; save, share or edit. */
export default function Viewer() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const chats = useChats((s) => s.chats);
  /** The picture with all its versions in this chat, the original first. */
  const found = useMemo(() => {
    for (const c of chats)
      for (const m of c.messages)
        for (const i of m.images ?? []) if (i.id === id) return { chatId: c.id, versions: versionsOf(c.messages, i), start: i };
    return null;
  }, [chats, id]);
  const versions = found?.versions ?? [];
  const [chosen, setChosen] = useState<string | null>(null);
  const [before, setBefore] = useState(false);
  const now = versions.find((x) => x.img.id === (chosen ?? id));
  const img = now?.img ?? found?.start ?? null;
  const first = versions[0]?.img;
  const name = (x: Version, n: number) => (x.original || n === 0 ? (lang === "ar" ? "الأصل" : "Original") : lang === "ar" ? `نسخة ${n}` : `Version ${n}`);
  /** Work goes on from an earlier version: written into the chat, so Zamil knows it too. */
  const goBack = () => {
    if (!found || !now) return;
    const n = versions.indexOf(now);
    const at = Date.now();
    useChats.getState().updateChat(found.chatId, (c) => ({
      ...c,
      updatedAt: at,
      messages: [
        ...c.messages,
        { id: uid(), role: "user", text: now.original ? (lang === "ar" ? "ارجع للصورة الأصلية، ونكمل منها." : "Back to the original photo; we go on from it.") : lang === "ar" ? `ارجع ${n ? `للنسخة ${n}` : "للنسخة الأولى"}، ونكمل منها.` : `Back to ${n ? `version ${n}` : "the first version"}; we go on from it.`, createdAt: at },
        { id: uid(), role: "agent", text: lang === "ar" ? "رجعنا إليها. قل لي ما التعديل التالي." : "We are back on it. Tell me the next change.", ...(now.original ? {} : { images: [now.img] }), createdAt: at + 1 },
      ],
    }));
    close();
  };

  const scale = useSharedValue(1);
  const saved = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const fade = useSharedValue(1);
  const close = () => router.back();

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = Math.max(1, Math.min(5, saved.value * e.scale));
    })
    .onEnd(() => {
      saved.value = scale.value;
    });
  const pan = Gesture.Pan()
    .onUpdate((e) => {
      tx.value = scale.value > 1 ? e.translationX : 0;
      ty.value = e.translationY;
      if (scale.value === 1) fade.value = 1 - Math.min(0.7, Math.abs(e.translationY) / 500);
    })
    .onEnd((e) => {
      if (scale.value === 1 && Math.abs(e.translationY) > 140) {
        runOnJS(close)();
        return;
      }
      if (scale.value === 1) {
        tx.value = withSpring(0);
        ty.value = withSpring(0);
        fade.value = withTiming(1);
      }
    });
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      const next = scale.value > 1 ? 1 : 2.5;
      scale.value = withSpring(next);
      saved.value = next;
      tx.value = withSpring(0);
      ty.value = withSpring(0);
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }] }));
  const bg = useAnimatedStyle(() => ({ opacity: fade.value }));

  if (!img) {
    return (
      <View style={{ flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center" }}>
        <IconButton name="close" label="Close" color="#fff" onPress={close} />
      </View>
    );
  }
  const ratio = img.width && img.height ? img.width / img.height : 1;
  const w = Math.min(width, height * ratio);
  return (
    <View style={{ flex: 1 }}>
      <Animated.View style={[{ position: "absolute", inset: 0, backgroundColor: "#000" }, bg]} />
      <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
        <Animated.View style={[{ flex: 1, alignItems: "center", justifyContent: "center" }, style]}>
          <Image source={{ uri: before && first ? first.url : img.url }} style={{ width: w, height: w / ratio }} contentFit="contain" transition={before ? 0 : 150} />
        </Animated.View>
      </GestureDetector>
      <View style={{ position: "absolute", top: insets.top + 6, left: 8, right: 8, flexDirection: "row", justifyContent: "space-between" }}>
        <IconButton name="close" label="Close" color="#fff" onPress={close} />
      </View>
      {versions.length > 1 && (
        <View style={{ position: "absolute", bottom: insets.bottom + 108, left: 0, right: 0, gap: 10, alignItems: "center" }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {img.id !== first?.id && (
              <Pressable
                onPressIn={() => setBefore(true)}
                onPressOut={() => setBefore(false)}
                accessibilityRole="button"
                style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: "center", backgroundColor: before ? "#fff" : "rgba(255,255,255,0.16)" }}
              >
                <Txt size={13} weight={600} color={before ? "#000" : "#fff"}>{lang === "ar" ? "اضغط مطولًا لرؤية الأصل" : "Hold to see the original"}</Txt>
              </Pressable>
            )}
            {img.id !== versions[versions.length - 1].img.id && (
              <Pressable onPress={goBack} accessibilityRole="button" style={{ minHeight: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: "center", backgroundColor: "#fff" }}>
                <Txt size={13} weight={700} color="#000">{lang === "ar" ? "ارجع لهذه النسخة" : "Go back to this one"}</Txt>
              </Pressable>
            )}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 12 }} style={{ flexGrow: 0 }}>
            {versions.map((x, n) => (
              <Pressable key={x.img.id} onPress={() => setChosen(x.img.id)} accessibilityRole="button" accessibilityLabel={name(x, n)} accessibilityState={{ selected: x.img.id === img.id }} style={{ alignItems: "center", gap: 3 }}>
                <Image source={{ uri: x.img.url }} style={{ width: 54, height: 54, borderRadius: 12, borderWidth: 2, borderColor: x.img.id === img.id ? "#fff" : "rgba(255,255,255,0.2)" }} contentFit="cover" />
                <Txt size={11} color="#fff">{name(x, n)}</Txt>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      <View style={{ position: "absolute", bottom: insets.bottom + 18, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 14 }}>
        {[
          { icon: "download" as const, label: t("save"), run: () => void saveImage(img) },
          { icon: "share" as const, label: t("share"), run: () => void shareImage(img) },
          {
            icon: "edit" as const,
            label: t("edit"),
            run: () => {
              useUi.getState().requestPrefill(t("promptEdit").replace("{id}", img.id), null);
              close();
            },
          },
        ].map((b) => (
          <View key={b.icon} style={{ alignItems: "center", gap: 4 }}>
            <View style={{ backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 26 }}>
              <IconButton name={b.icon} label={b.label} color="#fff" size={52} onPress={b.run} />
            </View>
            <Txt size={12} color="#fff" style={{ writingDirection: lang === "ar" ? "rtl" : "ltr" }}>
              {b.label}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}
