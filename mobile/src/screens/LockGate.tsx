import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useT } from "~/lib/i18n";
import { applyScreenshotBlock, lockEnabled, unlock } from "~/native/security";
import { Button } from "~/ui/Button";
import { Logo } from "~/ui/Logo";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

/** Optional fingerprint lock: at start, and after a minute in the background. */
export function LockGate({ children }: { children: ReactNode }) {
  const c = useColors();
  const t = useT();
  const [locked, setLocked] = useState(lockEnabled());
  const awayAt = useRef(0);

  const tryUnlock = async () => {
    if (await unlock(t("unlock"))) setLocked(false);
  };

  useEffect(() => {
    void applyScreenshotBlock();
    if (locked) void tryUnlock();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") awayAt.current = Date.now();
      if (s === "active" && lockEnabled() && awayAt.current && Date.now() - awayAt.current > 60_000) {
        setLocked(true);
        void tryUnlock();
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {locked && (
        <Animated.View
          entering={FadeIn}
          exiting={FadeOut}
          style={{ position: "absolute", inset: 0, backgroundColor: c.bg, alignItems: "center", justifyContent: "center", gap: 18, padding: 32 }}
        >
          <Logo size={72} />
          <Txt size={18} weight={600}>
            {t("lockTitle")}
          </Txt>
          <Button label={t("unlock")} icon="key" onPress={() => void tryUnlock()} />
        </Animated.View>
      )}
    </View>
  );
}
