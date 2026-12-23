import { useEffect, useRef, useState } from "react";
import { Alert, TextInput, View } from "react-native";
import { router } from "expo-router";
import type { Project } from "@/lib/client/projects";
import { uid } from "@/lib/client/chatState";
import { useLang, useT } from "~/lib/i18n";
import { useChats } from "~/store/chats";
import { Button, IconButton } from "~/ui/Button";
import { Row, Screen, Section } from "~/ui/Screen";
import { Sheet, type SheetRef } from "~/ui/Sheet";
import { Txt } from "~/ui/Txt";
import { fonts, radius, useColors } from "~/ui/theme";
import { track } from "~/lib/track";

/** Projects: a name and standing instructions; chats in a project share them (and its memories). */
export default function Projects() {
  useEffect(() => track("view_projects"), []);
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const projects = useChats((s) => s.projects);
  const chats = useChats((s) => s.chats);
  const sheet = useRef<SheetRef>(null);
  const [editing, setEditing] = useState<Project | null>(null);
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");

  const edit = (p: Project | null) => {
    setEditing(p);
    setName(p?.name ?? "");
    setInstructions(p?.instructions ?? "");
    sheet.current?.open();
  };
  const save = () => {
    const n = name.trim();
    if (!n) return;
    useChats.getState().setProjects((prev) =>
      editing ? prev.map((p) => (p.id === editing.id ? { ...p, name: n, instructions } : p)) : [{ id: uid(), name: n, instructions, files: [], createdAt: Date.now() }, ...prev],
    );
    sheet.current?.close();
  };
  const input = { borderWidth: 1, borderColor: c.borderStrong, borderRadius: radius.lg, padding: 12, color: c.text, fontSize: 15.5, fontFamily: lang === "ar" ? fonts.arabic[400] : fonts.latin[400], textAlign: (lang === "ar" ? "right" : "left") as "right" | "left" };

  return (
    <Screen title={t("projects")} right={<IconButton name="plus" label={lang === "ar" ? "مشروع جديد" : "New project"} onPress={() => edit(null)} />}>
      {projects.length === 0 && (
        <View style={{ alignItems: "center", gap: 12, marginTop: 24 }}>
          <Txt muted size={14.5} style={{ textAlign: "center" }}>
            {lang === "ar" ? "المشروع يجمع محادثات بتعليمات ثابتة (مثل: تقارير الشغل أو مذاكرة مادة)." : "A project groups chats with standing instructions (e.g. work reports, or a course you study)."}
          </Txt>
          <Button label={lang === "ar" ? "مشروع جديد" : "New project"} icon="plus" onPress={() => edit(null)} />
        </View>
      )}
      {projects.map((p) => {
        const count = chats.filter((ch) => ch.projectId === p.id && ch.messages.length).length;
        return (
          <Section key={p.id}>
            <Row icon="folder" label={p.name} hint={p.instructions ? p.instructions.slice(0, 90) : undefined} value={String(count)} onPress={() => edit(p)} />
            <Row
              icon="compose"
              label={lang === "ar" ? "محادثة جديدة في المشروع" : "New chat in this project"}
              onPress={() => {
                useChats.getState().newChat({ projectId: p.id });
                router.dismissTo("/");
              }}
              last
            />
          </Section>
        );
      })}
      <Sheet ref={sheet}>
        <View style={{ gap: 12 }}>
          <Txt size={16} weight={700}>
            {editing ? editing.name : lang === "ar" ? "مشروع جديد" : "New project"}
          </Txt>
          <TextInput value={name} onChangeText={setName} placeholder={lang === "ar" ? "اسم المشروع" : "Project name"} placeholderTextColor={c.muted} style={input} />
          <TextInput
            value={instructions}
            onChangeText={setInstructions}
            placeholder={lang === "ar" ? "تعليمات لزميل في هذا المشروع" : "Instructions for Zamil in this project"}
            placeholderTextColor={c.muted}
            multiline
            style={{ ...input, minHeight: 110, textAlignVertical: "top" }}
          />
          <View style={{ flexDirection: "row", gap: 10 }}>
            {editing && (
              <View style={{ flex: 1 }}>
                <Button
                  label={lang === "ar" ? "حذف" : "Delete"}
                  variant="danger"
                  full
                  onPress={() =>
                    Alert.alert(editing.name, lang === "ar" ? "حذف المشروع؟ تبقى محادثاته." : "Delete this project? Its chats stay.", [
                      { text: t("cancel"), style: "cancel" },
                      {
                        text: lang === "ar" ? "حذف" : "Delete",
                        style: "destructive",
                        onPress: () => {
                          useChats.getState().setProjects((prev) => prev.filter((x) => x.id !== editing.id));
                          useChats.getState().setMemories((prev) => prev.filter((m) => m.projectId !== editing.id));
                          sheet.current?.close();
                        },
                      },
                    ])
                  }
                />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Button label={lang === "ar" ? "حفظ" : "Save"} full onPress={save} disabled={!name.trim()} />
            </View>
          </View>
        </View>
      </Sheet>
    </Screen>
  );
}
