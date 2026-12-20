import { useEffect } from "react";
import { create } from "zustand";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Press } from "./Press";
import { Txt } from "./Txt";
import { radius, useColors } from "./theme";

interface ToastState {
  text: string | null;
  action?: { label: string; run: () => void };
  key: number;
  show: (text: string, action?: { label: string; run: () => void }) => void;
  hide: () => void;
}
const useToastStore = create<ToastState>((set) => ({
  text: null,
  key: 0,
  show: (text, action) => set((s) => ({ text, action, key: s.key + 1 })),
  hide: () => set({ text: null, action: undefined }),
}));

export const toast = (text: string, action?: { label: string; run: () => void }) => useToastStore.getState().show(text, action);

/** Small black pill at the bottom, like the website's toasts. */
export function ToastHost() {
  const { text, action, key, hide } = useToastStore();
  const c = useColors();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(hide, action ? 6000 : 3200);
    return () => clearTimeout(t);
  }, [key, text, action, hide]);
  if (!text) return null;
  return (
    <Animated.View
      key={key}
      entering={FadeInDown.springify().damping(18)}
      exiting={FadeOutDown.duration(180)}
      pointerEvents="box-none"
      style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 96, alignItems: "center" }}
    >
      <Animated.View
        style={{
          backgroundColor: c.invBg,
          borderRadius: radius.full,
          paddingVertical: 10,
          paddingHorizontal: 18,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          maxWidth: 520,
          elevation: 6,
        }}
      >
        <Txt size={14} weight={500} color={c.invText} style={{ flexShrink: 1 }}>
          {text}
        </Txt>
        {action && (
          <Press
            onPress={() => {
              action.run();
              hide();
            }}
          >
            <Txt size={14} weight={700} color={c.invText} style={{ textDecorationLine: "underline" }}>
              {action.label}
            </Txt>
          </Press>
        )}
      </Animated.View>
    </Animated.View>
  );
}
