import { useMemo } from "react";
import { useWindowDimensions, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Image } from "expo-image";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
  const img = useMemo(() => {
    for (const c of chats) for (const m of c.messages) for (const i of m.images ?? []) if (i.id === id) return i;
    return null;
  }, [chats, id]);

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
          <Image source={{ uri: img.url }} style={{ width: w, height: w / ratio }} contentFit="contain" transition={150} />
        </Animated.View>
      </GestureDetector>
      <View style={{ position: "absolute", top: insets.top + 6, left: 8, right: 8, flexDirection: "row", justifyContent: "space-between" }}>
        <IconButton name="close" label="Close" color="#fff" onPress={close} />
      </View>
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
