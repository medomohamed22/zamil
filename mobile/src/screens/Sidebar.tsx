import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Alert, SectionList, TextInput, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatConversation } from "@/lib/agents";
import { useLang, useT } from "~/lib/i18n";
import { haptic } from "~/native/haptics";
import { useAuth } from "~/store/auth";
import { useChats } from "~/store/chats";
import { deleteChatEverywhere } from "~/store/syncController";
import { Icon, type IconName } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Sheet, SheetItem, type SheetRef } from "~/ui/Sheet";
import { Txt } from "~/ui/Txt";
import { fonts, radius, useColors } from "~/ui/theme";

/** Chat history, grouped by date (like the website's sidebar), with search and long-press actions. */
export const Sidebar = memo(function Sidebar({ onClose, visible }: { onClose: () => void; visible: boolean }) {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const insets = useSafeAreaInsets();
  // While it is closed the list keeps what it had: nothing is worked out for a screen nobody sees.
  const kept = useRef<ChatConversation[]>(useChats.getState().chats);
  const chats = useChats((s) => (visible ? s.chats : kept.current));
  useEffect(() => {
    kept.current = chats;
  }, [chats]);
  const activeId = useChats((s) => s.activeId);
  const account = useAuth((s) => s.account);
  const [query, setQuery] = useState("");
  const wanted = useDeferredValue(query);
  const [target, setTarget] = useState<ChatConversation | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const sheet = useRef<SheetRef>(null);

  const sections = useMemo(() => {
    const q = wanted.trim().toLowerCase();
    const list = chats.filter((ch) => !ch.temporary && ch.messages.length > 0 && (!q || ch.title.toLowerCase().includes(q) || ch.messages.some((m) => m.text?.toLowerCase().includes(q))));
    const day = 86_400_000;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const today = start.getTime();
    const groups: { title: string; data: ChatConversation[] }[] = [
      { title: t("pinned"), data: [] },
      { title: t("today"), data: [] },
      { title: t("yesterday"), data: [] },
      { title: t("previous7"), data: [] },
      { title: t("older"), data: [] },
    ];
    for (const ch of list) {
      const at = ch.updatedAt ?? 0;
      const g = ch.pinned ? 0 : at >= today ? 1 : at >= today - day ? 2 : at >= today - 7 * day ? 3 : 4;
      groups[g].data.push(ch);
    }
    return groups.filter((g) => g.data.length);
  }, [chats, wanted, t]);

  const open = (id: string | null) => {
    useChats.getState().setActive(id);
    onClose();
  };
  const go = (path: "/settings" | "/library" | "/projects" | "/assistants" | "/space") => {
    onClose();
    router.push(path);
  };
  const nav = (icon: IconName, label: string, run: () => void) => (
    <Press onPress={run} scaleTo={0.98} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: radius.md }}>
      <Icon name={icon} size={19} color={c.text} />
      <Txt size={15} weight={500}>
        {label}
      </Txt>
    </Press>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.dark ? "#0a0a0a" : "#fafafa", paddingTop: insets.top + 8 }}>
      <View style={{ paddingHorizontal: 12, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: radius.full, backgroundColor: c.surface2, paddingHorizontal: 14 }}>
          <Icon name="search" size={17} color={c.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("searchChats")}
            placeholderTextColor={c.muted}
            style={{ flex: 1, color: c.text, fontFamily: lang === "ar" ? fonts.arabic[400] : fonts.latin[400], fontSize: 15, textAlign: lang === "ar" ? "right" : "left" }}
          />
        </View>
        {nav("compose", t("newChat"), () => open(null))}
        {nav("agents", t("assistantsNav"), () => go("/assistants"))}
        {nav("book", t("spaceNav"), () => go("/space"))}
        {nav("image", t("library"), () => go("/library"))}
        {nav("folder", t("projects"), () => go("/projects"))}
      </View>
      <SectionList
        sections={sections}
        keyExtractor={(ch) => ch.id}
        stickySectionHeadersEnabled={false}
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12 }}
        ListEmptyComponent={
          <Txt muted size={14} style={{ textAlign: "center", marginTop: 32 }}>
            {t("noChats")}
          </Txt>
        }
        renderSectionHeader={({ section }) => (
          <Txt size={12} weight={600} muted style={{ marginTop: 18, marginBottom: 6, paddingHorizontal: 12 }}>
            {section.title}
          </Txt>
        )}
        renderItem={({ item }) => (
          <Press
            onPress={() => open(item.id)}
            onLongPress={() => {
              haptic.select();
              setTarget(item);
              setNewTitle(item.title);
              setRenaming(false);
              sheet.current?.open();
            }}
            scaleTo={0.98}
            style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: item.id === activeId ? c.surface2 : "transparent" }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              {item.pinned && <Icon name="pin" size={13} color={c.muted} />}
              <Txt size={14.5} numberOfLines={1} style={{ flex: 1 }} weight={item.id === activeId ? 600 : 400}>
                {item.title || (lang === "ar" ? "محادثة" : "Chat")}
              </Txt>
            </View>
          </Press>
        )}
      />
      <View style={{ borderTopWidth: 1, borderColor: c.border, padding: 12, paddingBottom: insets.bottom + 12 }}>
        <Press onPress={() => go("/settings")} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${t("settings")}, ${account?.username ?? ""}`} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 6, borderRadius: radius.md }}>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
            <Txt weight={700} color={c.invText}>
              {(account?.username ?? "Z").slice(0, 1).toUpperCase()}
            </Txt>
          </View>
          <Txt weight={600} size={15} style={{ flex: 1 }} numberOfLines={1}>
            {account?.username ?? "Zamil"}
          </Txt>
          <Icon name="settings" size={20} color={c.muted} />
        </Press>
      </View>
      <Sheet ref={sheet} onClose={() => setRenaming(false)}>
        {target &&
          (renaming ? (
            <View style={{ gap: 12 }}>
              <TextInput
                autoFocus
                value={newTitle}
                onChangeText={setNewTitle}
                style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.lg, padding: 12, color: c.text, fontSize: 16, fontFamily: fonts.latin[400] }}
                onSubmitEditing={() => {
                  useChats.getState().updateChat(target.id, (ch) => ({ ...ch, title: newTitle.trim() || ch.title, updatedAt: Date.now() }));
                  sheet.current?.close();
                }}
              />
            </View>
          ) : (
            <View>
              <SheetItem icon="edit" label={t("rename")} onPress={() => setRenaming(true)} />
              <SheetItem
                icon="pin"
                label={target.pinned ? t("unpin") : t("pin")}
                onPress={() => {
                  useChats.getState().updateChat(target.id, (ch) => ({ ...ch, pinned: !ch.pinned, updatedAt: Date.now() }));
                  sheet.current?.close();
                }}
              />
              <SheetItem
                icon="trash"
                danger
                label={t("deleteChat")}
                onPress={() => {
                  sheet.current?.close();
                  Alert.alert(t("deleteChat"), t("deleteChatConfirm"), [
                    { text: t("cancel"), style: "cancel" },
                    { text: t("deleteChat"), style: "destructive", onPress: () => deleteChatEverywhere(target.id) },
                  ]);
                }}
              />
            </View>
          ))}
      </Sheet>
    </View>
  );
});
