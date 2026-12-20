import { useEffect, useState } from "react";
import { View } from "react-native";
import { useT } from "~/lib/i18n";
import { API_BASE } from "~/lib/config";
import { timeoutSignal } from "~/lib/api";
import { Icon } from "~/ui/Icon";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

/** A thin note when the phone can't reach Zamil (checked every 20 s while offline). */
export default function OfflineBanner() {
  const c = useColors();
  const t = useT();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const r = await fetch(`${API_BASE}/api/app/config`, { method: "GET", signal: timeoutSignal(8000) });
        if (alive) setOffline(!r.ok);
      } catch {
        if (alive) setOffline(true);
      }
    };
    void check();
    const id = setInterval(() => void check(), 20_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);
  if (!offline) return null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.surface2, paddingHorizontal: 16, paddingVertical: 8 }}>
      <Icon name="wifi-off" size={16} color={c.muted} />
      <Txt size={13} muted style={{ flex: 1 }}>
        {t("offline")}
      </Txt>
    </View>
  );
}
