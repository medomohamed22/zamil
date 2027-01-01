import type React from "react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, memo } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { Image } from "expo-image";
import * as DocumentPicker from "expo-document-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Location from "expo-location";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import type { Attachment } from "@/lib/agents";
import { uid } from "@/lib/client/chatState";
import { textDir, useLang, useT } from "~/lib/i18n";
import { isMedia } from "@/lib/studioFile";
import { giveFile, lookAt, mediaList, studioCaps } from "~/native/studio";
import { DocError, openDoc, uploadDoc } from "~/lib/readDoc";
import { haptic } from "~/native/haptics";
import { speechAvailable, useDictation } from "~/native/speech";
import { sendMessage, steerReply, stopReply, type ToolHint } from "~/store/send";
import { useChats } from "~/store/chats";
import { useMe } from "~/store/me";
import { Icon } from "~/ui/Icon";
import { IconButton } from "~/ui/Button";
import { Press } from "~/ui/Press";
import { Sheet, SheetItem, type SheetRef } from "~/ui/Sheet";
import { toast } from "~/ui/Toast";
import { Txt } from "~/ui/Txt";
import { fonts, radius, useColors } from "~/ui/theme";

const MAX_ATTACHMENTS = 5;

export const HINTS: { id: ToolHint; icon: "sparkle" | "globe" | "file" | "graduation" | "code" | "brain"; key: "hintImage" | "hintSearch" | "hintFile" | "hintStudy" | "hintCode" | "hintDeep" }[] = [
  { id: "image", icon: "sparkle", key: "hintImage" },
  { id: "search", icon: "globe", key: "hintSearch" },
  { id: "file", icon: "file", key: "hintFile" },
  { id: "study", icon: "graduation", key: "hintStudy" },
];

export interface ComposerHandle {
  prefill: (text: string, hint?: ToolHint | null) => void;
  addFiles: (files: { uri: string; name: string; mime: string; size?: number }[]) => void;
  setText: (text: string) => void;
}

/** Handed to the web view in pieces, so smaller than on the website. */
const MAX_MEDIA_BYTES = 200 * 1024 * 1024;

/** The message box: text, photos/files, tool hint, dictation, voice mode, send/stop. */
export const Composer = memo(forwardRef<ComposerHandle>(function Composer(_props, ref) {
  const c = useColors();
  const t = useT();
  const lang = useLang();
  const sending = useChats((s) => s.sendingId !== null);
  const me = useMe((s) => s.me);
  const maxChars = me?.user.tier === "free" ? me.trialInputChars : undefined;
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<Attachment[]>([]);
  /** Send was pressed while a file was still uploading. */
  const [waiting, setWaiting] = useState(false);
  const [hint, setHint] = useState<ToolHint | null>(null);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const menu = useRef<SheetRef>(null);
  const before = useRef("");
  const dictation = useDictation((spoken) => setText(before.current ? `${before.current} ${spoken}` : spoken));
  const canVoice = speechAvailable();

  const reading = atts.some((a) => a.extract === "reading");
  const empty = text.trim() === "" && atts.length === 0;
  // While a reply runs, text can be added to it (paid passes, like the website).
  const steerable = sending && me !== null && me.user.tier !== "free";
  const canSteer = steerable && text.trim() !== "" && atts.length === 0;

  useImperativeHandle(ref, () => ({
    prefill(next, h) {
      setText(next);
      setHint(h ?? null);
      setTimeout(() => inputRef.current?.focus(), 60);
    },
    addFiles(files) {
      void addFiles(files);
    },
    setText,
  }));

  async function readAttachment(att: Attachment, uri: string) {
    const patch = (p: Partial<Attachment>) => setAtts((prev) => prev.map((a) => (a.id === att.id ? { ...a, ...p } : a)));
    try {
      const id = await uploadDoc({ uri, name: att.name, mime: att.mime, size: att.size }, (p) => patch({ textInfo: `${p}%` }));
      patch({ extract: "ready", file: id, textInfo: undefined });
      // Its text arrives a little later (for later questions), also if the message is already sent.
      const r = await openDoc(id).catch(() => null);
      if (r?.text) {
        const read = { text: r.text, textInfo: r.info ?? undefined };
        patch(read);
        const st = useChats.getState();
        const chat = st.chats.find((x) => x.messages.some((m) => m.attachments?.some((a) => a.id === att.id)));
        const msg = chat?.messages.find((m) => m.attachments?.some((a) => a.id === att.id));
        if (chat && msg) st.updateMessage(chat.id, msg.id, (m) => ({ attachments: m.attachments?.map((a) => (a.id === att.id ? { ...a, ...read } : a)) }));
      }
    } catch (e) {
      const code = e instanceof DocError ? e.code : "unreadable";
      const why = t(code === "too_large" ? "fileTooLarge" : code === "unsupported" ? "fileUnsupported" : code === "limit" ? "fileReadLimit" : code === "offline" ? "fileOffline" : "fileUnreadable");
      patch({ extract: "failed", textInfo: undefined, extractError: why });
      toast(why);
    }
  }

  /** At most 25 seconds: without the original the small copy is used. */
  async function sendPhoto(id: string, f: { uri: string; name: string; mime: string; size?: number }) {
    const file = await Promise.race([uploadDoc(f, undefined, true).catch(() => undefined), new Promise<undefined>((ok) => setTimeout(() => ok(undefined), 25_000))]);
    setAtts((prev) => prev.map((a) => (a.id === id ? { ...a, extract: undefined, ...(file ? { file } : {}) } : a)));
  }

  /** Video and sound stay on the phone; Zamil gets their length and a few frames. */
  async function readMedia(att: Attachment, uri: string) {
    const patch = (p: Partial<Attachment>) => setAtts((prev) => prev.map((a) => (a.id === att.id ? { ...a, ...p } : a)));
    try {
      await giveFile(att.id, { uri, name: att.name, mime: att.mime }, (p) => patch({ textInfo: `${p}%` }));
      const seen = await lookAt(att.id, att.name);
      patch({ extract: "ready", textInfo: seen.info, ...(seen.sheet ? { dataUrl: seen.sheet } : {}) });
    } catch {
      patch({ extract: "failed", textInfo: undefined, extractError: t("mediaUnreadable") });
      toast(t("mediaUnreadable"));
    }
  }

  async function addFiles(files: { uri: string; name: string; mime: string; size?: number }[]) {
    const room = Math.max(0, MAX_ATTACHMENTS - atts.length);
    const picked = files.slice(0, room);
    if (files.length > room) toast(lang === "ar" ? `حد أقصى ${MAX_ATTACHMENTS} ملفات` : `Up to ${MAX_ATTACHMENTS} files`);
    const added: string[] = [];
    for (const f of picked) {
      const att: Attachment = { id: uid(), name: f.name, mime: f.mime || "application/octet-stream", size: f.size ?? 0 };
      if (att.mime.startsWith("image/")) {
        try {
          const r = await ImageManipulator.manipulateAsync(f.uri, [{ resize: { width: picked.length > 2 ? 1024 : 1280 } }], { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG, base64: true });
          att.dataUrl = `data:image/jpeg;base64,${r.base64}`;
          att.mime = "image/jpeg";
        } catch {
          continue;
        }
        // The model looks at the small copy; changes are made on the photo itself, so that goes up too.
        if (/^image\/(jpeg|png|webp)$/.test(f.mime)) {
          att.extract = "reading";
          void sendPhoto(att.id, f);
        }
        setAtts((prev) => [...prev, att]);
      } else if (isMedia(att)) {
        if ((f.size ?? 0) > MAX_MEDIA_BYTES || !studioCaps().includes("studio")) {
          toast(t("fileTooLarge"));
          continue;
        }
        // Scenes name their files, so no two may share a name.
        const known = new Set([...mediaList().map((x) => x[0]), ...atts.map((a) => a.name), ...added]);
        const dot = f.name.lastIndexOf(".");
        const [base, ext] = dot > 0 ? [f.name.slice(0, dot), f.name.slice(dot)] : [f.name, ""];
        for (let i = 2; known.has(att.name); i++) att.name = `${base} (${i})${ext}`;
        added.push(att.name);
        att.extract = "reading";
        setAtts((prev) => [...prev, att]);
        void readMedia(att, f.uri);
      } else {
        att.extract = "reading";
        // Data files are also kept for Python on the phone.
        if (/\.(xlsx|csv|tsv|json|txt)$/i.test(att.name) && studioCaps().includes("python")) void giveFile(att.id, { uri: f.uri, name: att.name, mime: att.mime }).catch(() => {});
        setAtts((prev) => [...prev, att]);
        void readAttachment(att, f.uri);
      }
    }
  }

  async function pickPhotos() {
    menu.current?.close();
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: true, selectionLimit: MAX_ATTACHMENTS, quality: 1 });
    if (!r.canceled) void addFiles(r.assets.map((a) => ({ uri: a.uri, name: a.fileName ?? (a.type === "video" ? "video.mp4" : "photo.jpg"), mime: a.mimeType ?? (a.type === "video" ? "video/mp4" : "image/jpeg"), size: a.fileSize })));
  }
  async function takePhoto() {
    menu.current?.close();
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return toast(t("cameraPermission"));
    const r = await ImagePicker.launchCameraAsync({ quality: 1 });
    if (!r.canceled) void addFiles(r.assets.map((a) => ({ uri: a.uri, name: a.fileName ?? "camera.jpg", mime: a.mimeType ?? "image/jpeg", size: a.fileSize })));
  }
  /** Written into the message, so the person sees exactly what is shared (to about 10 metres). */
  async function addLocation() {
    menu.current?.close();
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return toast(t("noLocation"));
      const recent = await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 200 });
      const { coords } =
        recent ??
        // High: satellites as well as the network, so it also works without a data connection.
        (await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 20_000)),
        ]).catch(async (e) => {
          const last = await Location.getLastKnownPositionAsync({ maxAge: 1_800_000 });
          if (last) return last;
          throw e;
        }));
      const at = `${t("myLocation")}: ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
      setText((v) => (v.trim() ? `${v.trim()}\n${at}` : `${at}\n`));
    } catch {
      toast(t("noLocation"));
    }
  }
  async function pickFiles() {
    menu.current?.close();
    const r = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
      type: ["application/pdf", "application/vnd.openxmlformats-officedocument.*", "text/*", "application/json", "image/*"],
    });
    if (!r.canceled) void addFiles(r.assets.map((a) => ({ uri: a.uri, name: a.name, mime: a.mimeType ?? "application/octet-stream", size: a.size })));
  }

  function submit() {
    if (dictation.listening) dictation.stop();
    const msg = text.trim();
    if (sending) {
      if (!canSteer) return;
      setText("");
      steerReply(msg);
      return;
    }
    if (!msg && !atts.length) return;
    // Zamil would only see the file's name: say so instead of sending a message it can't answer.
    const bad = atts.find((x) => x.extract === "failed");
    if (bad) {
      setWaiting(false);
      return toast(`${bad.name}: ${bad.extractError ?? t("fileUnreadable")} ${t("fileRemoveFirst")}`);
    }
    // Still uploading: it goes by itself when the upload ends.
    if (reading) return setWaiting(true);
    setWaiting(false);
    if (maxChars && msg.length > maxChars) return toast(t("trialTooLong").replace("{n}", String(maxChars)));
    const files = atts;
    const h = hint;
    setText("");
    setAtts([]);
    setHint(null);
    void sendMessage(msg, files, h ?? undefined);
  }

  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });
  useEffect(() => {
    if (waiting && !reading) submitRef.current();
  }, [waiting, reading]);

  const dir = text.trim() ? textDir(text, lang) : lang === "ar" ? "rtl" : "ltr";
  return (
    <View style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8, backgroundColor: c.bg }}>
      {atts.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
          {atts.map((a) => (
            <View key={a.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: c.border, borderRadius: radius.lg, padding: 6, paddingEnd: 4 }}>
              {a.dataUrl ? (
                <Image source={{ uri: a.dataUrl }} style={{ width: 40, height: 40, borderRadius: 10 }} contentFit="cover" />
              ) : (
                <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: c.invBg, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="file" size={18} color={c.invText} />
                </View>
              )}
              <View style={{ maxWidth: 130 }}>
                <Txt size={12.5} weight={600} numberOfLines={1}>
                  {a.name}
                </Txt>
                <Txt size={11.5} color={a.extract === "failed" ? c.danger : c.muted} numberOfLines={1}>
                  {a.extract === "reading" ? `${t("fileReading")} ${a.textInfo ?? ""}`.trim() : a.extract === "ready" ? t("fileRead") : a.extract === "failed" ? t("fileNotRead") : ""}
                </Txt>
              </View>
              <IconButton name="close" size={30} label={t("removeAttachment")} onPress={() => setAtts((p) => p.filter((x) => x.id !== a.id))} color={c.muted} />
            </View>
          ))}
        </ScrollView>
      )}
      {waiting && (
        <Txt size={12.5} muted weight={500} style={{ paddingHorizontal: 6, paddingBottom: 6 }}>
          {t("sendsAfterUpload")}
        </Txt>
      )}
      <View style={{ borderWidth: 1, borderColor: c.borderStrong, borderRadius: 26, backgroundColor: c.dark ? c.surface : c.bg, paddingHorizontal: 6, paddingTop: 4, paddingBottom: 6, elevation: c.dark ? 0 : 2, shadowColor: "#000" }}>
        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={setText}
          placeholder={steerable ? t("steerPlaceholder") : hint ? t(HINTS.find((h) => h.id === hint)!.key) : t("message")}
          placeholderTextColor={c.muted}
          multiline
          maxLength={maxChars}
          style={{
            minHeight: 44,
            maxHeight: 160,
            paddingHorizontal: 10,
            paddingVertical: 10,
            fontSize: 16,
            fontFamily: dir === "rtl" ? fonts.arabic[400] : fonts.latin[400],
            color: c.text,
            textAlign: dir === "rtl" ? "right" : "left",
            writingDirection: dir,
            textAlignVertical: "top",
          }}
          cursorColor={c.text}
          selectionColor={c.muted}
          accessibilityLabel={t("message")}
        />
        {maxChars !== undefined && text.length > maxChars * 0.6 && (
          <Txt size={11} color={text.length >= maxChars ? c.danger : c.muted} style={{ textAlign: "right", paddingHorizontal: 10 }}>
            {text.length} / {maxChars}
          </Txt>
        )}
        {dictation.error && (
          <Txt size={12.5} color={c.danger} style={{ paddingHorizontal: 10 }}>
            {dictation.error}
          </Txt>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <IconButton name="plus" label={t("attach")} onPress={() => menu.current?.open()} disabled={sending} />
          {hint && (
            <View>
              <Press onPress={() => setHint(null)} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.surface2, borderRadius: 999, paddingStart: 12, paddingEnd: 8, height: 32 }}>
                <Txt size={12.5} weight={600}>
                  {t(HINTS.find((h) => h.id === hint)!.key)}
                </Txt>
                <Icon name="close" size={13} color={c.text} />
              </Press>
            </View>
          )}
          <View style={{ flex: 1 }} />
          {canVoice && !sending && !dictation.listening && empty && (
            <View>
              <IconButton name="wave" label={t("voiceMode")} filled onPress={() => router.push("/voice")} />
            </View>
          )}
          {sending ? (
            <>
              {canSteer && <IconButton name="send" label={t("steerSend")} onPress={submit} />}
              <IconButton name="stop" label={t("stop")} filled onPress={stopReply} />
            </>
          ) : dictation.listening || empty ? (
            <Press
              onPress={() => {
                haptic.tap();
                if (dictation.listening) dictation.stop();
                else {
                  before.current = text.trim();
                  void dictation.start();
                }
              }}
              accessibilityLabel={dictation.listening ? t("voiceStop") : t("voiceInput")}
              style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: dictation.listening ? c.danger : "transparent" }}
            >
              <Icon name={dictation.listening ? "stop" : "mic"} size={20} color={dictation.listening ? "#fff" : c.text} />
            </Press>
          ) : (
            <IconButton name="send" label={t("send")} filled onPress={submit} disabled={empty || waiting} />
          )}
        </View>
      </View>
      <Sheet ref={menu}>
        <SheetItem icon="camera" label={t("takePhoto")} onPress={() => void takePhoto()} />
        <SheetItem icon="image" label={t("choosePhoto")} onPress={() => void pickPhotos()} />
        <SheetItem icon="paperclip" label={t("chooseFile")} onPress={() => void pickFiles()} />
        <SheetItem icon="globe" label={t("shareLocation")} onPress={() => void addLocation()} />
        <View style={{ height: 1, backgroundColor: c.border, marginVertical: 6 }} />
        {HINTS.map((h) => (
          <SheetItem
            key={h.id}
            icon={h.icon}
            label={t(h.key)}
            selected={hint === h.id}
            onPress={() => {
              setHint(h.id);
              menu.current?.close();
              setTimeout(() => inputRef.current?.focus(), 250);
            }}
          />
        ))}
      </Sheet>
    </View>
  );
}));
