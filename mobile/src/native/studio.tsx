/**
 * Zamil Studio on the phone: the website's /embed page in a web view does the drawing, video
 * work and Python with the same code as the website. This file is the app's side: it hands
 * over files piece by piece, saves what comes back, and keeps the account out of the page.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { EncodingType, readAsStringAsync } from "expo-file-system/legacy";
import { create } from "zustand";
import type { ClientToolEvent } from "@/lib/agent/types";
import { isMedia } from "@/lib/studioFile";
import { api } from "~/lib/api";
import { API_BASE } from "~/lib/config";
import { kv } from "~/lib/kv";
import { useAuth } from "~/store/auth";
import { useChats } from "~/store/chats";
import { saveLocal } from "./files";

const CAPS = "zamil-studio-caps";
const CHECKED = "zamil-studio-checked";
/** What this phone's web view can do, for the next message. */
export const studioCaps = (): string[] => kv.getJSON<string[]>(CAPS, []);

export interface PageMessage {
  op: string;
  token?: string;
  id?: number;
  ok?: boolean;
  error?: string;
  h?: number;
  full?: boolean;
  [k: string]: unknown;
}

/** Video and sound attached in any chat: file name → attachment id. */
export const mediaList = (): [string, string][] =>
  useChats.getState().chats.flatMap((c) => c.messages.flatMap((m) => (m.attachments ?? []).filter(isMedia).map((a) => [a.name, a.id] as [string, string])));

/** Pieces of a file made in the page, written to the phone as they come. */
const saving = new Map<string, { file: File; next: number }>();
export function takePiece(m: PageMessage) {
  const id = String(m.save);
  if (m.seq === 0) {
    const file = new File(Paths.cache, `studio-${id.replace(/\W/g, "")}`);
    if (file.exists) file.delete();
    file.create();
    saving.set(id, { file, next: 0 });
  }
  const s = saving.get(id);
  if (!s || s.next !== m.seq) return void saving.delete(id);
  const h = s.file.open();
  try {
    h.offset = h.size ?? 0;
    h.writeBytesSync(Uint8Array.from(atob(String(m.b64)), (c) => c.charCodeAt(0)));
  } finally {
    h.close();
  }
  s.next += 1;
  if (!m.last) return;
  saving.delete(id);
  void saveLocal(s.file.uri, String(m.name), String(m.mime));
}

/** One web view on /embed. The token marks messages of the page itself: scenes and mini pages run in frames inside it. */
export function EmbedView({ onMessage, onReady, onGone, style }: { onGone: () => void; onMessage: (m: PageMessage) => void; onReady: (send: (m: object) => void) => void; style: object }) {
  const web = useRef<WebView<object>>(null);
  const token = useMemo(() => Crypto.randomUUID(), []);
  const send = (m: object) => web.current?.injectJavaScript(`window.zamilEmbed&&window.zamilEmbed.receive(${JSON.stringify({ ...m, token })});true;`);
  return (
    <WebView<object>
      ref={web}
      source={{ uri: `${API_BASE}/embed` }}
      originWhitelist={[API_BASE, "about:*"]}
      onShouldStartLoadWithRequest={(r) => r.url.startsWith(`${API_BASE}/embed`) || r.url.startsWith(`${API_BASE}/studio/`) || r.url.startsWith(`${API_BASE}/py/`) || r.url.startsWith("about:")}
      onMessage={(e: WebViewMessageEvent) => {
        let m: PageMessage;
        try {
          m = JSON.parse(e.nativeEvent.data) as PageMessage;
        } catch {
          return;
        }
        if (m.op === "ready") {
          const caps = [...(m.python ? ["python"] : []), ...(m.studio ? ["studio"] : [])];
          kv.setJSON(CAPS, caps);
          onReady(send);
        } else if (m.token === token) onMessage(m);
      }}
      // The page ran out of memory, or there is no connection.
      onRenderProcessGone={onGone}
      onError={onGone}
      webviewDebuggingEnabled={API_BASE.startsWith("http://localhost:")}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      mediaPlaybackRequiresUserAction={false}
      overScrollMode="never"
      nestedScrollEnabled
      // Just under 1: some phones crash when a full web view takes part in a screen change.
      style={[{ backgroundColor: "transparent", opacity: 0.99 }, style]}
    />
  );
}

/* ------------------------------- Helper ------------------------------- */

/** The hidden page is loaded only while there is work, and a few minutes after. */
const useHost = create<{ on: boolean }>(() => ({ on: false }));
let sendToHost: ((m: object) => void) | null = null;
let ready: { wait: Promise<void>; go: () => void; fail: () => void } | null = null;
let off: ReturnType<typeof setTimeout> | undefined;
let n = 0;
const waiting = new Map<number, (m: PageMessage) => void>();

/** The page is gone: what waits for it fails now, and the next work starts a new one. */
function lost() {
  useHost.setState({ on: false });
  sendToHost = null;
  ready?.fail();
  ready = null;
  for (const [id, done] of waiting) done({ op: "answer", id, ok: false, error: "The studio stopped (not enough memory or no connection)." });
  waiting.clear();
}

/** Close the hidden page now if nothing needs it. */
function rest() {
  if (waiting.size) return;
  clearTimeout(off);
  useHost.setState({ on: false });
  sendToHost = null;
  ready = null;
}

function wake(): Promise<void> {
  clearTimeout(off);
  off = setTimeout(() => {
    if (waiting.size) return void wake();
    useHost.setState({ on: false });
    sendToHost = null;
    ready = null;
  }, 180_000);
  if (!ready) {
    // A page that never loads must not hold a reply for long.
    const late = setTimeout(() => sendToHost === null && lost(), 40_000);
    let go = () => {};
    let fail = () => {};
    const wait = new Promise<void>((ok, no) => {
      go = ok;
      fail = () => no(new Error("The studio did not open."));
    });
    wait.catch(() => {});
    ready = {
      wait,
      fail,
      go: () => {
        clearTimeout(late);
        go();
      },
    };
    useHost.setState({ on: true });
  }
  return ready.wait;
}
async function ask<T>(m: object, ms: number): Promise<T & PageMessage> {
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), ms));
  await Promise.race([wake(), late]);
  const id = ++n;
  try {
    return (await Promise.race([
      new Promise<PageMessage>((ok) => {
        waiting.set(id, ok);
        sendToHost?.({ ...m, id });
      }),
      late,
    ])) as T & PageMessage;
  } finally {
    waiting.delete(id);
  }
}

export function StudioHost() {
  const on = useHost((s) => s.on);
  const signedIn = useAuth((s) => s.status === "signedIn");
  // Once per start, a little later: learn what this phone's web view can do.
  useEffect(() => {
    if (!signedIn) return;
    // Loading a whole web page slows the phone down, so not at every start: after an update, and once
    // a week to drop files of chats that are gone.
    const mark = `${Application.nativeBuildVersion}:${Math.floor(Date.now() / 604_800_000)}`;
    if (kv.get(CHECKED) === mark) return;
    const keys = () => [...given, ...useChats.getState().chats.flatMap((x) => x.messages.flatMap((m) => (m.attachments ?? []).map((a) => a.id)))];
    const t = setTimeout(() => void wake().then(() => ask({ op: "keep", keys: keys() }, 30_000)).then(() => {
      kv.set(CHECKED, mark);
      rest();
    }).catch(() => {}), 15_000);
    return () => clearTimeout(t);
  }, [signedIn]);
  if (!on || !signedIn) return null;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: "absolute", width: 2, height: 2, left: 0, top: 0 }}>
      <EmbedView
        style={{ width: 2, height: 2 }}
        onGone={lost}
        onReady={(send) => {
          sendToHost = send;
          ready?.go();
        }}
        onMessage={(m) => {
          if (m.op === "save") takePiece(m);
          else if (m.op === "answer" && m.id !== undefined) waiting.get(m.id)?.(m);
        }}
      />
    </View>
  );
}

const given = new Set<string>();
const PIECE = 768 * 1024;
/** Copy a file of the phone into the page's storage, under the attachment's id. */
export async function giveFile(key: string, f: { uri: string; name: string; mime: string }, onProgress?: (percent: number) => void) {
  given.add(key);
  const size = new File(f.uri).size ?? 0;
  if (!size) throw new Error("empty");
  for (let at = 0, seq = 0; at < size; at += PIECE, seq++) {
    const b64 = await readAsStringAsync(f.uri, { encoding: EncodingType.Base64, position: at, length: Math.min(PIECE, size - at) });
    const r = await ask({ op: "put", key, name: f.name, mime: f.mime, seq, last: at + PIECE >= size, b64 }, 60_000);
    if (!r.ok) throw new Error("storage");
    onProgress?.(Math.min(100, Math.round(((at + PIECE) / size) * 100)));
  }
}
/** Length, size and a few frames of a file handed over before. */
export async function lookAt(key: string, name: string): Promise<{ info: string; sheet?: string }> {
  const r = await ask<{ info: string; sheet?: string }>({ op: "look", key, name }, 60_000);
  if (!r.ok) throw new Error(r.error);
  return r;
}

/** Work the server asked this phone for during a reply. */
export async function answerTool(event: ClientToolEvent, chatId: string) {
  const attachments = (useChats.getState().chats.find((c) => c.id === chatId)?.messages ?? []).flatMap((m) => (m.attachments ?? []).map((a) => ({ id: a.id, name: a.name })));
  let result: { ok?: boolean; unavailable?: boolean; stdout?: string; stderr?: string };
  try {
    const { type: _t, ...rest } = event;
    void _t;
    const r = await ask<{ result: typeof result }>({ op: "tool", event: rest, attachments, media: mediaList() }, 150_000);
    result = r.ok ? r.result : { unavailable: true, stderr: r.error };
  } catch (e) {
    result = { unavailable: true, stderr: e instanceof Error ? e.message : "failed" };
  }
  await api("/api/ai/client-result", { id: event.id, result }).catch(() => api("/api/ai/client-result", { id: event.id, result: { ok: result.ok, stdout: result.stdout, stderr: "The files could not be sent back (too large)." } }).catch(() => {}));
}

/** The height a card's page asks for. */
export function useCardHeight(first: number): [number, (h: number) => void] {
  const [h, set] = useState(first);
  return [h, (v) => Number.isFinite(v) && v > 20 && set(Math.min(1_600, v))];
}
