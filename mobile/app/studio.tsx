import { useEffect } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { StudioWeb, useFullCard } from "~/chat/StudioWeb";
import { useColors } from "~/ui/theme";

/** A studio card on the whole screen. */
export default function StudioFull() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const card = useFullCard((s) => s.card);
  useEffect(() => {
    if (!card) router.back();
  }, [card]);
  return <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom }}>{card && <StudioWeb card={card} full />}</View>;
}
