import { View } from "react-native";
import { useLang } from "~/lib/i18n";
import { useChats } from "~/store/chats";
import { IconButton } from "~/ui/Button";
import { Screen, Section } from "~/ui/Screen";
import { Txt } from "~/ui/Txt";
import { useColors } from "~/ui/theme";

/** What Zamil remembers about you (and per project); delete anything. */
export default function Memory() {
  const c = useColors();
  const lang = useLang();
  const memories = useChats((s) => s.memories);
  const projects = useChats((s) => s.projects);
  const groups = [
    { title: lang === "ar" ? "عنك" : "About you", items: memories.filter((m) => !m.projectId) },
    ...projects.map((p) => ({ title: p.name, items: memories.filter((m) => m.projectId === p.id) })),
  ].filter((g) => g.items.length);
  return (
    <Screen title={lang === "ar" ? "الذاكرة" : "Memory"}>
      {groups.length === 0 && (
        <Txt muted size={14.5} style={{ textAlign: "center", marginTop: 24 }}>
          {lang === "ar" ? "لم يحفظ زميل أي شيء بعد." : "Zamil hasn't saved anything yet."}
        </Txt>
      )}
      {groups.map((g) => (
        <Section key={g.title} title={g.title}>
          {g.items.map((m, i) => (
            <View key={m.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingStart: 14, paddingEnd: 4, paddingVertical: 8, borderBottomWidth: i === g.items.length - 1 ? 0 : 1, borderColor: c.border }}>
              <Txt size={14.5} style={{ flex: 1 }}>
                {m.text}
              </Txt>
              <IconButton name="trash" size={36} color={c.muted} label={lang === "ar" ? "حذف" : "Delete"} onPress={() => useChats.getState().setMemories((prev) => prev.filter((x) => x.id !== m.id))} />
            </View>
          ))}
        </Section>
      ))}
    </Screen>
  );
}
