import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, TextInput, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { router } from "expo-router";
import { ASSISTANT_ICONS, templates, type AssistantRow } from "@/lib/assistants";
import { STUDIO_TEXT } from "@/lib/studioText";
import { assistantIcon } from "~/chat/StartScreen";
import { api, ApiError } from "~/lib/api";
import { API_BASE } from "~/lib/config";
import { textDir, useLang, useT } from "~/lib/i18n";
import { authHeader } from "~/lib/session";
import { track } from "~/lib/track";
import { useChats } from "~/store/chats";
import { Button, IconButton } from "~/ui/Button";
import { Icon } from "~/ui/Icon";
import { Press } from "~/ui/Press";
import { Screen, Section } from "~/ui/Screen";
import { Txt } from "~/ui/Txt";
import { fonts, radius, useColors } from "~/ui/theme";

interface Studio {
  assistants: AssistantRow[];
  files: { id: string; name: string; info: string; chars: number }[];
  skills: { name: string }[];
  limits: { tasks: boolean; assistants: number; files: number; fileChars: number };
}
type Draft = Omit<AssistantRow, "id"> & { id?: string };
const MAX_UPLOAD = 4 * 1024 * 1024;
const BLANK: Draft = { name: "", icon: "sparkle", description: "", instructions: "", skills: [], file_ids: [], starters: [] };
const studio = <T,>(body: Record<string, unknown>) => api<T>("/api/studio", body, { timeoutMs: 60_000 });

/** Specialised assistants, and the files the user keeps with Zamil (same account data as the website). */
export default function Assistants() {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const s = STUDIO_TEXT[lang];
  const [tab, setTab] = useState(0);
  const [data, setData] = useState<Studio | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [idea, setIdea] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);

  const say = useCallback((code?: string) => setError(code === "limit" ? s.limit : code === "space" ? s.space : code === "server_full" ? s.full : code === "paid_only" ? s.paid : s.err), [s]);
  const load = useCallback(async () => {
    try {
      setData(await studio<Studio>({ action: "list" }));
    } catch {
      setError(s.err);
    }
  }, [s]);
  useEffect(() => {
    track("view_assistants");
    void load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError("");
    try {
      await fn();
    } catch (e) {
      say(e instanceof ApiError ? e.code : undefined);
    } finally {
      setBusy("");
    }
  };
  const put = async (d: Draft) => {
    const r = await studio<{ ok: boolean; error?: string }>({ action: "put_assistant", ...d, starters: d.starters.map((x) => x.trim()).filter(Boolean) });
    if (!r.ok) say(r.error);
    else await load();
    return r.ok;
  };
  const chatWith = ({ id, name, icon, description, starters }: AssistantRow) => {
    useChats.getState().newChat({ assistant: { id, name, icon, description, starters } });
    router.dismissTo("/");
  };
  const remove = (label: string, run: () => void) =>
    Alert.alert(label, undefined, [
      { text: t("cancel"), style: "cancel" },
      { text: s.del, style: "destructive", onPress: run },
    ]);

  async function upload() {
    const picked = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: ["application/pdf", "application/vnd.openxmlformats-officedocument.*", "text/*", "application/json"],
    });
    if (picked.canceled) return;
    await act("upload", async () => {
      let problem = "";
      for (const f of picked.assets.slice(0, 10)) {
        setBusy(`${s.reading} ${f.name}`);
        if ((f.size ?? 0) > MAX_UPLOAD) {
          problem = `${f.name}: ${s.big}`;
          continue;
        }
        const form = new FormData();
        form.append("file", { uri: f.uri, name: f.name, type: f.mimeType ?? "application/octet-stream" } as unknown as Blob);
        const res = await fetch(`${API_BASE}/api/files/extract`, { method: "POST", body: form, headers: authHeader() });
        const d = (await res.json().catch(() => ({}))) as { text?: string; info?: string | null };
        if (!res.ok || !d.text) {
          problem = `${f.name}: ${s.bad}`;
          continue;
        }
        const r = await studio<{ ok: boolean; error?: string }>({ action: "add_file", name: f.name, info: d.info ?? "", text: d.text });
        if (!r.ok) {
          problem = r.error === "limit" ? s.limit : r.error === "space" ? s.space : r.error === "server_full" ? s.full : s.err;
          break;
        }
      }
      await load();
      if (problem) setError(problem);
    });
  }

  const input = (value: string, onChange: (v: string) => void, o: { lines?: number; max: number; hint?: string; label?: string }) => {
    const dir = value.trim() ? textDir(value, lang) : lang === "ar" ? "rtl" : "ltr";
    return (
      <TextInput
        value={value}
        onChangeText={onChange}
        maxLength={o.max}
        multiline={!!o.lines}
        placeholder={o.hint}
        placeholderTextColor={c.muted}
        accessibilityLabel={o.label ?? o.hint}
        style={{
          borderWidth: 1,
          borderColor: c.borderStrong,
          borderRadius: radius.lg,
          paddingHorizontal: 12,
          paddingVertical: 10,
          minHeight: o.lines ? o.lines * 24 + 20 : 46,
          color: c.text,
          fontSize: 15,
          lineHeight: 24,
          fontFamily: dir === "rtl" ? fonts.arabic[400] : fonts.latin[400],
          textAlign: dir === "rtl" ? "right" : "left",
          writingDirection: dir,
          textAlignVertical: "top",
        }}
      />
    );
  };
  const field = (label: string, child: React.ReactNode, hint?: string) => (
    <View style={{ gap: 6 }}>
      <Txt size={13.5} weight={600}>
        {label}
      </Txt>
      {hint ? (
        <Txt size={12.5} muted>
          {hint}
        </Txt>
      ) : null}
      {child}
    </View>
  );
  const chip = (label: string, onPress: () => void, o: { on?: boolean; off?: boolean } = {}) => (
    <Press
      key={label}
      onPress={onPress}
      disabled={o.off}
      accessibilityRole="button"
      accessibilityState={{ selected: !!o.on, disabled: !!o.off }}
      style={{ minHeight: 40, maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, borderColor: o.on ? c.invBg : c.borderStrong, backgroundColor: o.on ? c.invBg : "transparent", paddingHorizontal: 16, opacity: o.off ? 0.4 : 1 }}
    >
      <Txt size={13.5} weight={600} color={o.on ? c.invText : c.text} numberOfLines={1} style={{ flexShrink: 1 }}>
        {label}
      </Txt>
    </Press>
  );
  const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
  const problem = error ? (
    <Txt size={14} color={c.danger} accessibilityRole="alert">
      {error}
    </Txt>
  ) : null;

  if (draft && data) {
    const toggle = (k: "skills" | "file_ids", v: string) => setDraft({ ...draft, [k]: draft[k].includes(v) ? draft[k].filter((x) => x !== v) : [...draft[k], v] });
    const pick = (k: "skills" | "file_ids", rows: { id: string; name: string }[], none: string) =>
      rows.length ? (
        <View style={wrap}>{rows.map((r) => <View key={r.id}>{chip(r.name, () => toggle(k, r.id), { on: draft[k].includes(r.id) })}</View>)}</View>
      ) : (
        <Txt size={13} muted>
          {none}
        </Txt>
      );
    return (
      <Screen title={draft.name || s.make}>
        <View style={wrap}>
          {ASSISTANT_ICONS.map((i) => (
            <Press key={i} onPress={() => setDraft({ ...draft, icon: i })} accessibilityLabel={`${s.icon}: ${i}`} accessibilityState={{ selected: draft.icon === i }} style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border, backgroundColor: draft.icon === i ? c.invBg : "transparent" }}>
              <Icon name={assistantIcon(i)} size={18} color={draft.icon === i ? c.invText : c.text} />
            </Press>
          ))}
        </View>
        {field(s.name, input(draft.name, (name) => setDraft({ ...draft, name }), { max: 60, label: s.name }))}
        {field(s.desc, input(draft.description, (description) => setDraft({ ...draft, description }), { max: 240, label: s.desc }))}
        {field(s.instr, input(draft.instructions, (instructions) => setDraft({ ...draft, instructions }), { max: 6000, lines: 8, label: s.instr }))}
        {field(s.files, pick("file_ids", data.files, s.noFiles), s.filesHint)}
        {field(s.skills, pick("skills", data.skills.map((x) => ({ id: x.name, name: x.name })), s.noSkills))}
        {field(s.starters, input(draft.starters.join("\n"), (v) => setDraft({ ...draft, starters: v.split("\n").slice(0, 4) }), { max: 480, lines: 3, label: s.starters }))}
        {problem}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button label={s.save} full busy={busy === "save"} disabled={!draft.name.trim() || !draft.instructions.trim()} onPress={() => void act("save", async () => void ((await put(draft)) && setDraft(null)))} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={s.cancel}
              variant="outline"
              full
              onPress={() => {
                setDraft(null);
                setError("");
              }}
            />
          </View>
        </View>
      </Screen>
    );
  }

  const paid = data?.limits.tasks ?? false;
  const have = new Set(data?.assistants.map((a) => a.name));
  const ready = templates(lang).filter((x) => !have.has(x.name));
  const chars = data?.files.reduce((n, f) => n + f.chars, 0) ?? 0;
  const head = (icon: string, name: string, desc: string, end?: React.ReactNode) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
        <Icon name={assistantIcon(icon)} size={19} color={c.invText} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt size={15} weight={600}>
          {name}
        </Txt>
        <Txt size={13} muted>
          {desc}
        </Txt>
      </View>
      {end}
    </View>
  );
  const card = { borderWidth: 1, borderColor: c.border, borderRadius: radius.xl, padding: 14, gap: 12 } as const;

  return (
    <Screen title={t("assistantsNav")}>
      <View style={{ flexDirection: "row", backgroundColor: c.surface2, borderRadius: 999, padding: 4 }}>
        {s.tabs.map((name, i) => (
          <Press key={name} onPress={() => setTab(i)} accessibilityRole="tab" accessibilityState={{ selected: tab === i }} style={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 999, backgroundColor: tab === i ? c.bg : "transparent" }}>
            <Txt size={14} weight={600} muted={tab !== i}>
              {name}
            </Txt>
          </Press>
        ))}
      </View>
      {problem}
      {!data && !error && <ActivityIndicator color={c.text} style={{ marginTop: 40 }} />}
      {data && !paid && (
        <View style={card}>
          <Txt size={14}>{s.paid}</Txt>
          <View style={wrap}>{chip(s.plans, () => router.push("/plans"))}</View>
        </View>
      )}
      {data && tab === 0 && (
        <>
          {paid && (
            <View style={card}>
              <Txt size={15} weight={700}>
                {s.make}
              </Txt>
              {input(idea, setIdea, { max: 1000, lines: 2, hint: s.idea })}
              <View style={wrap}>
                {chip(
                  busy === "draft" ? s.building : s.build,
                  () =>
                    void act("draft", async () => {
                      const d = await studio<Draft>({ action: "draft_assistant", idea });
                      setDraft({ ...BLANK, ...d, skills: [], file_ids: [] });
                      setIdea("");
                    }),
                  { on: true, off: busy !== "" || !idea.trim() },
                )}
                {chip(s.blank, () => setDraft(BLANK))}
              </View>
            </View>
          )}
          {data.assistants.length > 0 && (
            <View style={{ gap: 8 }}>
              <Txt size={14} weight={700}>
                {s.mine}
              </Txt>
              {data.assistants.map((a) => (
                <View key={a.id} style={card}>
                  {head(a.icon, a.name, a.description)}
                  <View style={wrap}>
                    {chip(s.chat, () => chatWith(a), { on: true })}
                    {chip(s.edit, () => setDraft(a))}
                    {chip(
                      s.del,
                      () =>
                        remove(a.name, () =>
                          void act(a.id, async () => {
                            await studio({ action: "delete_assistant", id: a.id });
                            useChats.getState().setChats((prev) => prev.map((ch) => (ch.assistant?.id === a.id ? { ...ch, assistant: undefined, updatedAt: Date.now() } : ch)));
                            await load();
                          }),
                        ),
                      { off: busy === a.id },
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
          {paid && ready.length > 0 && (
            <View style={{ gap: 8 }}>
              <Txt size={14} weight={700}>
                {s.ready}
              </Txt>
              {ready.map((x) => (
                <View key={x.name} style={card}>
                  {head(x.icon, x.name, x.description, chip(s.add, () => void act(x.name, async () => void (await put({ ...BLANK, ...x }))), { off: busy !== "" }))}
                </View>
              ))}
            </View>
          )}
        </>
      )}
      {data && tab === 1 && (
        <>
          <Txt size={14} muted>
            {s.libHint}
          </Txt>
          {paid && (
            <View style={{ gap: 8 }}>
              <Button label={busy.startsWith(s.reading) ? busy : s.upload} icon="plus" full disabled={busy !== ""} onPress={() => void upload()} />
              <Txt size={12.5} muted style={{ textAlign: "center" }}>
                {s.used.replace("{a}", String(data.files.length)).replace("{b}", String(data.limits.files)).replace("{p}", String(Math.round((chars / Math.max(1, data.limits.fileChars)) * 100)))}
              </Txt>
            </View>
          )}
          {data.files.length === 0 ? (
            <Txt weight={600} style={{ textAlign: "center", marginTop: 32 }}>
              {s.empty}
            </Txt>
          ) : (
            <Section>
              {data.files.map((f, i) => (
                <View key={f.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingStart: 14, paddingEnd: 6, minHeight: 60, borderTopWidth: i ? 1 : 0, borderColor: c.border }}>
                  <Icon name="file" size={19} color={c.text} />
                  <View style={{ flex: 1 }}>
                    <Txt size={14.5} weight={600} numberOfLines={1}>
                      {f.name}
                    </Txt>
                    <Txt size={12.5} muted numberOfLines={1}>
                      {f.info || s.pages.replace("{n}", f.chars.toLocaleString("en-US"))}
                    </Txt>
                  </View>
                  <IconButton
                    name="trash"
                    label={`${s.del}: ${f.name}`}
                    color={c.muted}
                    disabled={busy === f.id}
                    onPress={() =>
                      remove(f.name, () =>
                        void act(f.id, async () => {
                          await studio({ action: "delete_file", id: f.id });
                          await load();
                        }),
                      )
                    }
                  />
                </View>
              ))}
            </Section>
          )}
        </>
      )}
    </Screen>
  );
}
