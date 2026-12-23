import { Share, View } from "react-native";
import { router } from "expo-router";
import type { SpaceCard } from "@/lib/agent/types";
import { SPACE_TEXT } from "@/lib/spaceText";
import { useLang, useT } from "~/lib/i18n";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Txt } from "~/ui/Txt";
import { radius, useColors } from "~/ui/theme";

/** What a reply saved, with a way to open it. */
export function SpaceCards({ cards }: { cards: SpaceCard[] }) {
  const c = useColors();
  const t = useT();
  const s = SPACE_TEXT[useLang()];
  return cards.map((x) => (
    <View key={`${x.kind}:${x.id}`} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, paddingHorizontal: 12, paddingVertical: 10, marginTop: 8 }}>
      <Icon name={x.kind === "deck" ? "graduation" : x.kind === "page" ? "globe" : "list"} size={19} color={c.text} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt size={14.5} weight={600} numberOfLines={1}>
          {x.title}
        </Txt>
        {x.note || x.url ? (
          <Txt size={12.5} muted numberOfLines={1}>
            {x.url ? x.url.replace("https://", "") : x.kind === "deck" ? s.cards.replace("{n}", x.note ?? "") : x.note}
          </Txt>
        ) : null}
      </View>
      <Press
        onPress={() => (x.kind === "page" ? void Share.share({ message: x.url ?? "" }) : router.push({ pathname: "/space", params: { tab: x.kind === "deck" ? "cards" : "records", id: x.id } }))}
        accessibilityRole="button"
        style={{ minHeight: 38, justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: c.borderStrong, paddingHorizontal: 14 }}
      >
        <Txt size={13} weight={600}>
          {x.kind === "page" ? t("share") : x.kind === "deck" ? s.viewDeck : s.viewRecords}
        </Txt>
      </Press>
    </View>
  ));
}
