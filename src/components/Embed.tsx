"use client";

import { useEffect, useRef, useState } from "react";
import { AppCard } from "./AppCard";
import { Diagram } from "./Diagram";
import { EmbedContext } from "./embedContext";
import { ProjectCard } from "./ProjectCard";
import { StudioCard } from "./StudioCard";
import type { ClientToolEvent } from "@/lib/agent/types";
import type { ChatFile } from "@/lib/agents";
import { getBlobs, keepOnly, putBlobs } from "@/lib/client/blobStore";
import { setAppSave } from "@/lib/client/download";
import { canRunPython, clientToolResult, rawKey, toBase64 } from "@/lib/client/python";
import { canUseStudio, lookAtMedia, setMediaIds } from "@/lib/client/studio";
import type { UILang } from "@/lib/i18n";

/**
 * What the app asks for (JSON through window.zamilEmbed.receive). The app keeps the account and
 * the files; this page only draws and computes, so it never sees a session.
 */
type Ask = { token?: string } & (
  | { op: "put"; id: number; key: string; name: string; mime: string; seq: number; last: boolean; b64: string }
  | { op: "keep"; id: number; keys: string[] }
  | { op: "look"; id: number; key: string; name: string }
  | { op: "tool"; id: number; event: Omit<ClientToolEvent, "type">; attachments: { id: string; name: string }[]; media: [string, string][] }
  | { op: "show"; id: number; what: "studio" | "project" | "app" | "diagram"; file?: ChatFile; code?: string; lang: UILang; dark: boolean; full?: boolean; media?: [string, string][] }
);

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage(s: string): void };
    zamilEmbed?: { receive(m: Ask): void };
  }
}
/** Given by the app: frames inside this page can also post to it, but don't know this. */
let token: string | undefined;
const tell = (m: object) => window.ReactNativeWebView?.postMessage(JSON.stringify({ ...m, token }));
const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const CHUNK = 768 * 1024;

/** A file made here goes to the app in pieces; the app writes it to the phone. */
async function saveToApp(name: string, blob: Blob) {
  const id = Math.random().toString(36).slice(2);
  for (let i = 0, seq = 0; i < blob.size || seq === 0; i += CHUNK, seq++) {
    const b64 = await toBase64(await blob.slice(i, i + CHUNK).arrayBuffer());
    tell({ op: "save", save: id, name, mime: blob.type, seq, last: i + CHUNK >= blob.size, b64 });
  }
}

const parts = new Map<string, Uint8Array<ArrayBuffer>[]>();
async function work(m: Exclude<Ask, { op: "show" }>): Promise<object> {
  if (m.op === "put") {
    if (m.seq === 0) parts.set(m.key, []);
    parts.get(m.key)?.push(bytesOf(m.b64));
    if (!m.last) return { ok: true };
    const file = new Blob(parts.get(m.key) ?? [], { type: m.mime });
    parts.delete(m.key);
    return { ok: await putBlobs([{ id: rawKey(m.key), url: file }]) };
  }
  if (m.op === "keep") {
    await keepOnly(rawKey(""), m.keys.map(rawKey));
    return { ok: true };
  }
  if (m.op === "look") {
    const b = (await getBlobs([rawKey(m.key)])).get(rawKey(m.key));
    if (!(b instanceof Blob)) throw new Error("missing");
    return { ok: true, ...(await lookAtMedia(new File([b], m.name, { type: b.type }))) };
  }
  setMediaIds(() => new Map(m.media));
  return { ok: true, result: await clientToolResult(m.event, m.attachments) };
}

export function Embed() {
  const [card, setCard] = useState<Extract<Ask, { op: "show" }> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAppSave(saveToApp);
    // One at a time: pieces of a file must arrive in order.
    let line = Promise.resolve();
    window.zamilEmbed = {
      receive(m) {
        token = m.token;
        if (m.op === "show") {
          document.documentElement.classList.toggle("dark", m.dark);
          document.documentElement.style.colorScheme = m.dark ? "dark" : "light";
          document.documentElement.dir = m.lang === "ar" ? "rtl" : "ltr";
          setMediaIds(() => new Map(m.media ?? []));
          setCard(m);
          return;
        }
        line = line.then(async () => {
          let r: object;
          try {
            r = await work(m);
          } catch (e) {
            r = { ok: false, error: e instanceof Error ? e.message : "failed" };
          }
          tell({ op: "answer", id: m.id, ...r });
        });
      },
    };
    tell({ op: "ready", studio: canUseStudio(), video: typeof VideoEncoder !== "undefined", python: canRunPython() });
    return () => setAppSave(null);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (!el || card?.full) return;
    const o = new ResizeObserver(() => tell({ op: "height", h: Math.ceil(el.getBoundingClientRect().height) }));
    o.observe(el);
    return () => o.disconnect();
  }, [card]);
  if (!card) return null;
  const fix = (error: string) => tell({ op: "fix", error });
  const f = card.file as ChatFile;
  return (
    <EmbedContext value={{ inApp: true, full: card.full === true, onFull: (full) => tell({ op: "full", full }) }}>
      <style>{"html,body{background:transparent!important;overflow:hidden}"}</style>
      <div ref={box} className="[&>*]:!mt-0">
        {card.what === "studio" ? (
          <StudioCard file={f} lang={card.lang} onFix={fix} />
        ) : card.what === "project" ? (
          <ProjectCard file={f} lang={card.lang} />
        ) : card.what === "app" ? (
          <AppCard file={f} lang={card.lang} onFix={fix} />
        ) : (
          <Diagram code={card.code ?? ""} lang={card.lang} fallback={<pre dir="ltr" className="overflow-x-auto rounded-xl bg-black p-3 text-[13px] text-neutral-100">{card.code}</pre>} />
        )}
      </div>
    </EmbedContext>
  );
}
